// Theme music: where a show's theme comes from, and the quiet copy the pages play.
// Run: node --test tests/themes.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, addWatch, KEYS } from './mock.js';
import { makeMediaRoot, hasFfmpeg } from './media.js';

const config = mkdtempSync(join(tmpdir(), 'sb-themes-'));
process.env.SB_CONFIG_DIR = config;
const skip = hasFfmpeg() ? false : 'needs ffmpeg';
const BEAR = 10, SEVERANCE = 11;
let mocks, media, server, base, admin, kid, themes;

const caller = () => {
  let cookie = '';
  return async (path, body) => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1', Cookie: cookie }, body: body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const type = r.headers.get('content-type') || '';
    return { status: r.status, type, headers: r.headers, data: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
};
const tone = (path, seconds = 6, more = []) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-af', 'volume=15dB', ...more, path]);
/** How loud a file is, in LUFS, and how long, in seconds */
const heard = (body) => {
  const f = join(config, 'heard.mp3');
  writeFileSync(f, body);
  const out = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${f}" -af ebur128 -f null - 2>&1`]).toString();
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(out);
  return { lufs: Number(/I:\s+(-?[\d.]+) LUFS\s*$/m.exec(out.slice(out.lastIndexOf('Integrated loudness')))[1]), seconds: h * 3600 + m * 60 + Number(s) };
};

before(async () => {
  if (skip) return;
  media = makeMediaRoot();
  mocks = await startMocks({ media });
  addWatch(mocks.state);
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_WIKIDATA_URL = mocks.urls.wikidata;
  mocks.state.themes = { file: join(config, 'server.mp3'), asked: [] };
  tone(mocks.state.themes.file);
  const store = await import('../src/store.js');
  const auth = await import('../src/auth.js');
  themes = await import('../src/themes.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  admin = caller();
  kid = caller();
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const id of ['sonarr', 'radarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/settings/playback', { mappings: [{ from: '/data/movies', to: media.movies }, { from: '/data/tv', to: media.tv }] });
  const k = await admin('/api/people', { displayName: 'Kid', username: 'kid', password: 'kid-password-1' });
  assert.equal(k.status, 200);
  const id = store.get().users.find((u) => u.username === 'kid').id;
  store.get().users.find((u) => u.id === id).limit = 'kids';
  await kid('/api/login', { username: 'kid', password: 'kid-password-1' });
});
after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await mocks.stop();
});
const theme = async (id, who = admin) => (await who(`/api/library/show/${id}/theme`)).data.url;
const kept = () => readdirSync(themes.dir());

test('no theme anywhere: the page just stays quiet', { skip }, async () => {
  assert.equal(await theme(BEAR), null);
  assert.equal((await admin('/api/library/show/999/theme')).status, 404);
});

test('Plex\'s theme is fetched once, made quiet, and kept', { skip }, async () => {
  mocks.state.watch.plex.find((x) => x.ratingKey === '910').theme = '/library/metadata/910/theme/1700000000';
  assert.equal((await admin('/api/settings/services/plex/save', { url: mocks.urls.plex, key: KEYS.plex })).status, 200);
  const url = await theme(SEVERANCE);
  assert.match(url, /^\/api\/stream\/theme\/11\/[0-9a-f]{20}$/);
  const r = await admin(url);
  assert.deepEqual([r.status, r.type, r.headers.get('accept-ranges')], [200, 'audio/mpeg', 'bytes']);
  const h = heard(r.data);
  assert.ok(h.lufs < -26 && h.lufs > -36, `quiet: ${h.lufs} LUFS`);
  assert.ok(Math.abs(h.seconds - 6) < 0.3, `${h.seconds} s`);
  assert.equal(await theme(SEVERANCE), url);
  assert.deepEqual(mocks.state.themes.asked, ['plex']);
  assert.deepEqual(kept().length, 1, 'nothing half-made is left');
});

test('Jellyfin has one that Plex doesn\'t', { skip }, async () => {
  assert.equal(await theme(BEAR), null);
  assert.equal((await admin('/api/settings/services/jellyfin/save', { url: mocks.urls.jellyfin, key: KEYS.jellyfin })).status, 200);
  assert.equal((await admin(await theme(BEAR))).status, 200);
  assert.deepEqual(mocks.state.themes.asked, ['plex', 'jellyfin']);
});

test('a file in the show\'s folder comes first, and a long one is cut short', { skip }, async () => {
  const dir = join(media.tv, 'The Bear');
  const before = await theme(BEAR);
  mkdirSync(join(dir, 'theme-music'), { recursive: true });
  tone(join(dir, 'theme-music', 'Opening.flac'));
  const flac = await theme(BEAR);
  assert.notEqual(flac, before);
  assert.equal((await admin(flac)).type, 'audio/mpeg');
  tone(join(dir, 'theme.mp3'), 200);
  const mp3 = await theme(BEAR);
  assert.notEqual(mp3, flac);
  assert.ok(Math.abs(heard((await admin(mp3)).data).seconds - 90) < 0.5);
  // A link that leads out of the media folder isn't followed, and a broken file is passed over quietly
  rmSync(join(dir, 'theme.mp3'));
  rmSync(join(dir, 'theme-music'), { recursive: true });
  symlinkSync(mocks.state.themes.file, join(dir, 'theme.mp3'));
  assert.equal(await theme(BEAR), before);
  rmSync(join(dir, 'theme.mp3'));
  writeFileSync(join(dir, 'theme.mp3'), 'not music');
  assert.equal(await theme(BEAR), null);
  rmSync(join(dir, 'theme.mp3'));
});

test('everyone can turn it off for themselves, and kids\' limits count', { skip }, async () => {
  const url = await theme(SEVERANCE);
  assert.equal((await admin('/api/me')).data.play.themeMusic, true);
  assert.equal((await admin('/api/me/play', { themeMusic: false })).data.play.themeMusic, false);
  assert.equal(await theme(SEVERANCE), null);
  await admin('/api/me/play', { themeMusic: true });
  assert.equal(await theme(SEVERANCE), url);
  assert.equal((await kid('/api/library/show/11/theme')).status, 403);
  assert.equal((await kid(url)).status, 403);
  assert.equal((await fetch(base + url)).status, 401);
});

test('the clean-up knows them', { skip }, async () => {
  const { AREAS } = await import('../src/cleanup.js');
  const a = AREAS.find((x) => x.id === 'themes');
  assert.equal(a.dir(), themes.dir());
  assert.ok(kept().length && kept().every((f) => a.keep.test(f)));
});
