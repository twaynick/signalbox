// Watch together: one clock for everyone, who holds it up, and who may join.
// Run: node --test tests/together.test.js

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-together-'));

let mocks, server, base, store, auth, together;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  together = await import('../src/together.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  await admin('/api/people', { displayName: 'Jake', username: 'jake', password: 'jake-password-1' });
  await jake('/api/login', { username: 'jake', password: 'jake-password-1' });
  // The middle of a day, so nothing here crosses midnight
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  mock.timers.enable({ apis: ['Date'], now: noon.getTime() });
});
after(async () => {
  mock.timers.reset();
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
    return { status: res.status, data: await res.json() };
  };
}
const admin = client();
const mom = client();
const jake = client();

const go = (ms) => { mock.timers.setTime(Date.now() + ms); together.tick(Date.now()); };
/** A pretend player: remembers its place in the room and answers check-ins */
function player(call, code, { loose = false } = {}) {
  const p = { me: '', last: null };
  p.join = async () => { const r = await call(`/api/together/${code}/join`, { me: p.me, loose, on: 'Test' }); if (r.status === 200) { p.me = r.data.me; p.last = r.data; } return r; };
  p.say = async (state, pos, extra = {}) => { const r = await call(`/api/together/${code}/sync`, { me: p.me, key: p.last.key, cue: p.last.cue, dur: 6000, state, pos, ...extra }); if (r.status === 200) p.last = r.data; return r.data; };
  p.wait = () => call(`/api/together/${code}/wait?me=${p.me}&rev=${p.last.rev}`);
  p.leave = () => call(`/api/together/${code}/leave`, { me: p.me });
  return p;
}
const at = (v) => v.pos + (v.running ? Math.max(0, v.age) / 1000 : 0);
async function pair(opts = {}) {
  const code = (await admin('/api/together', { kind: 'movie', id: 2, pos: 100, ...opts })).data.code;
  const a = player(admin, code, { loose: opts.aLoose });
  const b = player(mom, code, { loose: opts.bLoose });
  await a.join();
  await b.join();
  return { code, a, b };
}

test('nothing starts until everyone has loaded, and then all start at the same moment', async () => {
  const { code, a, b } = await pair();
  assert.match(code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
  assert.equal(b.last.paused, true);
  await a.say('ready', 100);
  let v = await a.say('ready', 100, { act: 'play' });
  assert.equal(v.running, false);
  assert.deepEqual(v.waiting, ['Mom']);
  v = await b.say('loading', 0);
  assert.equal(v.heldByMe, true);
  assert.equal(v.note.text, 'Tanner pressed play');
  v = await b.say('ready', 100);
  assert.equal(v.running, true);
  assert.equal(v.age, -800, 'a little later, so the news gets to everyone first');
  const w = await a.say('ready', 100);
  assert.equal(w.since, v.since);
  go(10800);
  assert.equal(at(await a.say('playing', 110)), 110);
  await a.leave(); await b.leave();
});

test('a pause and a skip reach everyone, and a held-open call hears about it at once', async () => {
  const { a, b } = await pair();
  await a.say('ready', 100); await b.say('ready', 100);
  await a.say('ready', 100, { act: 'play' });
  go(5800);
  await b.say('playing', 105);
  const waiting = b.wait();
  await new Promise((r) => setTimeout(r, 50));
  await a.say('playing', 105.2, { act: 'pause' });
  let v = (await waiting).data;
  assert.equal(v.paused, true);
  assert.equal(v.pos, 105.2);
  assert.equal(v.note.text, 'Tanner paused');
  assert.equal((await a.say('ready', 105.2)).note, null, 'no message about what you did yourself');
  // Skipping: both have to load the new place first
  await b.say('ready', 105.2, { act: 'play' });
  go(2000);
  v = await b.say('playing', 106, { act: 'seek', to: 3725 });
  assert.equal(v.running, false);
  assert.equal(v.pos, 3725);
  v = await a.say('playing', 106);
  assert.equal(v.note.text, 'Mom skipped to 1:02:05');
  assert.equal((await b.say('ready', 3725)).running, false);
  assert.equal((await a.say('ready', 107)).running, false, 'the old place doesn\'t count as ready');
  assert.equal((await a.say('ready', 3725.1)).running, true);
  await a.leave(); await b.leave();
});

test('everyone waits for a video that runs out, but not forever', async () => {
  const { a, b } = await pair();
  await a.say('ready', 100); await b.say('ready', 100);
  await a.say('ready', 100, { act: 'play' });
  go(10800);
  let v = await b.say('stalled', 109);
  assert.equal(v.running, false);
  assert.equal(v.pos, 109, 'back to where it stopped, so nothing is missed');
  v = await a.say('ready', 109);
  assert.deepEqual(v.waiting, ['Mom']);
  for (let i = 0; i < 3; i++) { go(9000); await b.say('stalled', 109); v = await a.say('ready', 109); }
  assert.equal(v.running, true);
  // Caught up again: counts again
  go(5000);
  await b.say('playing', at(v) + 5);
  assert.equal(together._rooms.values().next().value.members.get(b.me).ok, true);
  await a.leave(); await b.leave();
});

test('somebody who goes quiet has left, and an empty room goes after a while', async () => {
  const { code, a, b } = await pair();
  await a.say('ready', 100); await b.say('ready', 100);
  await a.say('ready', 100, { act: 'play' });
  for (let i = 0; i < 4; i++) { go(4000); await a.say('playing', 100); }
  assert.equal(a.last.people.length, 1);
  assert.equal(a.last.note.text, 'Mom left');
  assert.equal(a.last.running, true);
  assert.equal((await b.say('playing', 100), (await mom(`/api/together/${code}/sync`, { me: b.me })).status), 409);
  await b.join();
  assert.equal(b.last.people.length, 2);
  assert.equal(b.last.running, true, 'coming back doesn\'t stop the others');
  await a.leave(); await b.leave();
  go(16 * 60000);
  assert.equal((await admin(`/api/together/${code}`)).status, 404);
});

test('the clock follows a Roku, which can\'t speed up or slow down', async () => {
  const { a, b } = await pair({ bLoose: true });
  await a.say('ready', 100);
  // It lands on the picture before the place asked for: everyone goes there
  let v = await b.say('ready', 97);
  assert.equal(v.pos, 97);
  assert.equal((await a.say('ready', 97)).pos, 97);
  await a.say('ready', 97, { act: 'play' });
  go(10800);
  await a.say('playing', 107);
  v = await b.say('playing', 106.4);
  assert.ok(Math.abs(at(v) - 106.4) < 0.01);
  assert.equal(v.running, true);
  // Two Rokus: the slowest one sets the pace
  await a.leave(); await b.leave();
  const two = await pair({ aLoose: true, bLoose: true });
  await two.a.say('ready', 100); await two.b.say('ready', 100);
  await two.a.say('playing', 100, { act: 'play' });
  go(5000);
  await two.b.say('playing', 104);
  v = await two.a.say('playing', 105);
  assert.ok(Math.abs(at(v) - 104) < 0.01);
  await two.a.leave(); await two.b.leave();
});

test('the next episode opens for everyone, once', async () => {
  const code = (await admin('/api/together', { kind: 'episode', id: 401 })).data.code;
  const a = player(admin, code); const b = player(mom, code);
  await a.join(); await b.join();
  await a.say('ready', 0); await b.say('ready', 0);
  await a.say('ready', 0, { act: 'play' });
  await a.say('playing', 5900, { act: 'next', from: 'episode:401', kind: 'episode', id: 402 });
  const v = await b.say('playing', 5900, { act: 'next', from: 'episode:401', kind: 'episode', id: 402 });
  assert.equal(v.key, 'episode:402');
  assert.equal(v.cue, a.last.cue);
  assert.equal(v.pos, 0);
  assert.equal(v.running, false);
  await a.leave(); await b.leave();
});

test('who can be asked, and what they see', async () => {
  const names = (r) => r.data.friends.map((f) => f.name);
  assert.deepEqual(names(await admin('/api/together')), ['Mom', 'Jake']);
  assert.deepEqual(names(await jake('/api/together')), ['Tanner'], 'members don\'t get a list of who else has an account');
  const { data } = await jake('/api/together', { kind: 'movie', id: 2, invite: [1, 2] });
  assert.equal(data.failed.length, 1);
  assert.equal((await admin('/api/together')).data.rooms[0].who, 'Jake');
  assert.equal((await mom('/api/together')).data.rooms.length, 0);
  // Mom has the link: from then on it's in her list too, and they know each other
  assert.equal((await mom(`/api/together/${data.code.toLowerCase()}`)).data.title, 'Paddington in Peru');
  assert.equal((await mom('/api/together')).data.rooms.length, 1);
  const j = player(jake, data.code); const m = player(mom, data.code);
  await j.join(); await m.join();
  assert.deepEqual(names(await jake('/api/together')), ['Tanner', 'Mom']);
  // Nobody can speak for someone else
  assert.equal((await mom(`/api/together/${data.code}/sync`, { me: j.me, act: 'pause' })).status, 409);
  await j.leave(); await m.leave();
  assert.equal((await mom('/api/together/ZZZ-ZZZ')).status, 404);
});

test('a kids\' profile can\'t join something above its limit', async () => {
  const kid = store.get().users.find((u) => u.username === 'jake');
  kid.limit = 'little';
  const { data } = await admin('/api/together', { kind: 'movie', id: 6, invite: [kid.id] });
  assert.match(data.failed[0], /Jake's profile can't play/);
  assert.equal((await jake(`/api/together/${data.code}`)).status, 403);
  assert.equal((await jake(`/api/together/${data.code}/join`, {})).status, 403);
  delete kid.limit;
});
