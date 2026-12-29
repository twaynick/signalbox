// The Links card: people's own links, where the server may get icons from, and what counts as an icon.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = mkdtempSync(join(tmpdir(), 'sb-links-'));
process.env.SB_CONFIG_DIR = dir;
process.env.SB_LOCKED_USERS = 'demo';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]);
const SVG = '<?xml version="1.0"?><!-- hi --><svg xmlns="http://www.w3.org/2000/svg"><style>@media (prefers-color-scheme: dark) { path { fill: #fff } }</style><script>alert(1)</script></svg>';
let site, at, server, base, links, store;
const hits = [];

before(async () => {
  site = http.createServer((req, res) => {
    hits.push(req.url);
    const page = (html, status = 200) => { res.writeHead(status, { 'Content-Type': 'text/html' }); res.end(html); };
    const go = (to) => { res.writeHead(302, { Location: to }); res.end(); };
    const png = () => { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(PNG); };
    const p = req.url;
    if (p === '/app/') { res.writeHead(200, { 'Content-Encoding': 'gzip' }); return res.end(gzipSync('<html><head><link rel="shortcut icon" href="small.ico"><link rel=apple-touch-icon href=\'big.png?a=1&amp;b=2\'></head>')); }
    if (p === '/app/big.png?a=1&b=2') return png();
    if (p === '/svg') return page('<link rel="icon" href="/logo.svg">');
    if (p === '/logo.svg') { res.writeHead(200); return res.end(SVG); }
    if (p === '/manifest') return page('<link rel="manifest" href="/m/site.json">');
    if (p === '/m/site.json') return page(JSON.stringify({ icons: [{ src: 'i.png', sizes: '192x192' }] }));
    if (p === '/m/i.png') return png();
    if (p === '/data') return page(`<link rel="icon" href="data:image/png;base64,${PNG.toString('base64')}">`);
    if (p === '/trap') return go('http://169.254.169.254/latest/meta-data/');
    if (p === '/loop') return go('/loop');
    if (p === '/huge.png') { res.writeHead(200); res.write(PNG); return res.end(Buffer.alloc(2 * 1024 * 1024)); }
    return page('<h1>Not found</h1>', p === '/soft' ? 200 : 404);
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  at = `http://127.0.0.1:${site.address().port}`;
  store = await import('../src/store.js');
  links = await import('../src/links.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await new Promise((r) => site.close(r));
});

function client() {
  let cookie = '';
  return async (path, body, raw = false) => {
    const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json', 'X-SignalBox': '1' } : {}) }, body: body && JSON.stringify(body) });
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    if (raw) return { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) };
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
const admin = client();
const mom = client();
const demo = client();
const newest = (r) => r.data.links[r.data.links.length - 1];
const iconOf = async (who, url, extra = {}) => { const r = await who('/api/me/links', { url, name: 'Thing', ...extra }); assert.equal(r.status, 200, JSON.stringify(r.data)); return who(`/api/me/links/${newest(r).id}/icon`, null, true); };

test('set up two people and a demo account', async () => {
  const auth = await import('../src/auth.js');
  const r = await admin('/api/setup', { code: auth.setupCode ? auth.setupCode() : store.get().setupCode, username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (const u of ['mom', 'demo']) assert.equal((await admin('/api/people', { username: u, displayName: u, password: `${u}-password-1` })).status, 200);
  assert.equal((await mom('/api/login', { username: 'mom', password: 'mom-password-1' })).status, 200);
  assert.equal((await demo('/api/login', { username: 'demo', password: 'demo-password-1' })).status, 200);
});

test('addresses: what people type becomes a web address, and nothing else gets in', () => {
  const same = { 'github.com': 'https://github.com/', ' https://a.example/x?y=1#z ': 'https://a.example/x?y=1#z', '192.168.1.10': 'http://192.168.1.10/', 'nas:5000/x': 'http://nas:5000/x', '10.0.0.5:8006': 'https://10.0.0.5:8006/', 'router.lan': 'http://router.lan/' };
  for (const [typed, full] of Object.entries(same)) assert.equal(links.address(typed), full);
  for (const bad of ['', 'two words', 'javascript:alert(1)', 'javascript://x/%0aalert(1)', 'file:///etc/passwd', 'data:text/html,x', 'mailto:a@b.c', 'https://', 'https://me:secret@example.com', null, 7]) assert.throws(() => links.address(bad), { status: 400 }, String(bad));
});

test('a link to a service SignalBox knows gets its logo', () => {
  const svc = (url, name = 'x') => links.serviceOf({ url, name });
  assert.equal(svc('https://radarr.example.com/'), 'radarr');
  assert.equal(svc('http://pi-hole.lan/'), 'pihole');
  assert.equal(svc('https://ha.example.com/', 'Home Assistant'), 'homeassistant');
  assert.equal(svc('https://pve.example.com/', 'Proxmox'), 'proxmox');
  assert.equal(svc('https://gitea.com/'), null, 'the project\'s own site');
  assert.equal(svc('https://www.npmjs.com/', 'npm'), null);
  assert.equal(svc('https://github.com/', 'GitHub'), 'github');
  assert.equal(svc('https://github.com/twaynick/signalbox', 'SignalBox code'), null, 'a page on GitHub keeps its own icon');
  assert.equal(svc('https://gitlab.com/', 'GitLab'), null);
});

test('everyone has their own links: add, change, order, remove', async () => {
  assert.equal((await client()('/api/me/links')).status, 401);
  await admin('/api/me/links', { url: 'github.com' });
  await admin('/api/me/links', { url: 'https://www.example.com', name: '  My\nsite ', group: 'Work', note: 'x'.repeat(200) });
  let r = await admin('/api/me/links', { url: 'https://radarr.example.com', name: 'Radarr' });
  assert.deepEqual(r.data.links.map((l) => [l.name, l.group, l.svc]), [['github.com', '', null], ['My site', 'Work', null], ['Radarr', '', 'radarr']]);
  assert.equal(r.data.links[1].note.length, 80);
  const [a, b, c] = r.data.links.map((l) => l.id);
  assert.deepEqual((await mom('/api/me/links')).data.links, [], 'nobody else sees them');
  assert.equal((await mom(`/api/me/links/${a}`, { name: 'Mine now' })).status, 404);
  assert.equal((await mom(`/api/me/links/${a}/delete`, {})).status, 404);
  assert.equal((await mom(`/api/me/links/${a}/icon`, null, true)).status, 404);
  r = await admin('/api/me/links/order', { ids: [c, a], id: c, group: 'Work' });
  assert.deepEqual(r.data.links.map((l) => l.id), [c, a, b], 'one that isn\'t named goes last');
  assert.equal(r.data.links[0].group, 'Work');
  const v = r.data.links[1].v;
  r = await admin(`/api/me/links/${a}`, { name: 'GitHub' });
  assert.deepEqual([r.data.links[1].name, r.data.links[1].v === v], ['GitHub', true], 'a new name keeps the icon');
  assert.equal((await admin(`/api/me/links/${a}`, { url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await admin('/api/me/links')).data.links[1].url, 'https://github.com/');
  for (const x of [a, b, c]) r = await admin(`/api/me/links/${x}/delete`, {});
  assert.deepEqual(r.data.links, []);
  assert.equal((await demo('/api/me/links', { url: 'github.com' })).status, 403, 'a shared demo account can\'t');
});

test('icons come from the page, a manifest, the page itself or the usual files', async () => {
  let r = await iconOf(admin, `${at}/app/`);
  assert.deepEqual([r.status, r.headers.get('content-type')], [200, 'image/png'], 'the bigger one, on a gzipped page');
  assert.ok(r.body.equals(PNG));
  assert.ok(!hits.includes('/app/small.ico'));
  const n = hits.length;
  await iconOf(admin, `${at}/app/`);
  assert.equal(hits.length, n, 'kept after the first time');
  assert.equal(readdirSync(join(dir, 'cache', 'links')).length, 1);
  for (const p of ['/manifest', '/data']) assert.equal((await iconOf(admin, at + p)).status, 200, p);
  assert.equal((await iconOf(admin, `${at}/soft`, { icon: `${at}/m/i.png` })).status, 200, 'a picture they picked');
  r = await iconOf(admin, `${at}/svg`);
  assert.equal(r.headers.get('content-type'), 'image/svg+xml');
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*sandbox/, 'opened by itself, a drawing can\'t run anything');
  assert.match(r.body.toString(), /max-width: 0/, 'the same in dark mode');
});

test('no icon: pages that aren\'t pictures, huge files, loops', async () => {
  for (const [url, extra] of [[`${at}/soft`], [`${at}/loop`], [`${at}/soft`, { icon: `${at}/huge.png` }], ['http://127.0.0.1:1/']]) assert.equal((await iconOf(admin, url, extra)).status, 404, url);
  const { data } = await admin('/api/me/links');
  const l = data.links.find((x) => x.url === `${at}/soft` && !x.icon);
  const n = hits.length;
  await admin(`/api/me/links/${l.id}/icon`, null, true);
  assert.equal(hits.length, n, 'not asked again right away');
  const r = await admin(`/api/me/links/${l.id}/refresh`, {});
  assert.notEqual(r.data.links.find((x) => x.id === l.id).v, l.v);
  await admin(`/api/me/links/${l.id}/icon`, null, true);
  assert.ok(hits.length > n, 'unless they ask');
});

test('people who aren\'t admins can\'t use icons to look around the network', async () => {
  const n = hits.length;
  const port = site.address().port;
  // The first is one the admin's link already found: it isn't handed out either
  for (const url of [`${at}/app/`, `http://localhost:${port}/app/`, `http://2130706433:${port}/app/`, `http://[::1]:${port}/`, `http://[::ffff:127.0.0.1]:${port}/app/`]) assert.equal((await iconOf(mom, url)).status, 404, url);
  assert.equal((await iconOf(mom, 'https://example.invalid/', { icon: `${at}/m/i.png` })).status, 404);
  assert.equal(hits.length, n, 'nothing was even asked');
  const no = ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.17.0.2', '192.168.1.10', '100.64.0.7', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', '2600::1', '::ffff:10.0.0.1', '::ffff:a00:1'];
  for (const ip of no) assert.equal(links.mayOpen(ip, false), false, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '::ffff:8.8.8.8']) assert.equal(links.mayOpen(ip, false), true, ip);
});

test('redirects are checked too, and nobody gets to a cloud server\'s credentials', async () => {
  for (const ip of ['169.254.169.254', '::ffff:169.254.169.254', 'fe80::1']) assert.equal(links.mayOpen(ip, true), false, ip);
  assert.equal((await iconOf(admin, `${at}/trap`)).status, 404);
});

test('the icons show in Cached files and can be emptied', async () => {
  const c = await admin('/api/settings/cache');
  assert.ok(c.data.areas.find((a) => a.id === 'links').files >= 4);
  await admin('/api/settings/cache/clear', { id: 'links' });
  assert.equal(existsSync(join(dir, 'cache', 'links')) && readdirSync(join(dir, 'cache', 'links')).length, 0);
});

test('there\'s a limit', async () => {
  let r;
  for (let i = 0; i <= links.MAX_LINKS; i++) r = await mom('/api/me/links', { url: `https://s${i}.example.com` });
  assert.equal(r.status, 400);
  assert.equal((await mom('/api/me/links')).data.links.length, links.MAX_LINKS);
});
