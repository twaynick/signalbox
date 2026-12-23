// Two-factor sign-in: turning it on, signing in with app and recovery codes, lockouts, TVs, and the ways back in.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base32, codeAt, matchStep } from '../src/totp.js';

const dir = mkdtempSync(join(tmpdir(), 'sb-tfa-'));
process.env.SB_CONFIG_DIR = dir;

let server, base, store, auth;
const ADMIN = { username: 'tanner', password: 'correct-horse-battery' };
const MOM = { username: 'mom', password: 'mom-password-1' };

before(async () => {
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

function client() {
  let cookie = '';
  return async (path, body, headers = {}) => {
    const res = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-SignalBox': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}
const admin = client();
const mom = client();
const user = (name) => store.get().users.find((u) => u.username === name);
/** The code the app shows now. Each works once, so forget the last one used, as if 30 seconds had gone by. */
const appCode = (name) => { const u = user(name); u.tfa.lastStep = 0; return codeAt(u.tfa.secret, Math.floor(Date.now() / 30000)); };
const wrongCode = (name) => { const s = user(name).tfa.secret; const at = Math.floor(Date.now() / 30000); const near = [-2, -1, 0, 1, 2].map((d) => codeAt(s, at + d)); return ['000000', '111111', '222222', '333333', '444444', '555555'].find((c) => !near.includes(c)); };
const login = (who, code) => client()('/api/login', { ...who, ...(code === undefined ? {} : { code }) });

let recovery;

test('codes match the published examples (RFC 6238)', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [t, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
    assert.equal(codeAt(secret, Math.floor(t / 30)), code);
    assert.equal(matchStep(secret, code, t * 1000), Math.floor(t / 30));
    assert.equal(matchStep(secret, code, (t + 30) * 1000), Math.floor(t / 30), 'a clock half a minute off still works');
    assert.equal(matchStep(secret, code, (t + 90) * 1000), null);
  }
});

test('turning it on takes the password, then a code from the app', async () => {
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), ...ADMIN, displayName: 'Tanner' })).status, 200);
  await admin('/api/people', { ...MOM, displayName: 'Mom' });
  assert.equal((await mom('/api/login', MOM)).status, 200, 'off for everyone to start with');
  assert.deepEqual((await mom('/api/me/two-factor')).data, { on: false, recoveryLeft: 0, locked: false });
  assert.equal((await client()('/api/me/two-factor')).status, 401);

  assert.equal((await mom('/api/me/two-factor/finish', { code: '123456' })).status, 410, 'nothing started');
  assert.equal((await mom('/api/me/two-factor/start', { password: 'nope' })).status, 403);
  const s = await mom('/api/me/two-factor/start', { password: MOM.password });
  assert.equal(s.status, 200);
  assert.match(s.data.secret, /^[A-Z2-7]{32}$/);
  assert.match(s.data.url, /^otpauth:\/\/totp\/SignalBox:mom\?secret=[A-Z2-7]{32}&issuer=SignalBox/);
  assert.match(s.data.qr, /^data:image\/png;base64,/);
  assert.equal((await login(MOM)).status, 200, 'not on until a code proves the app has it');

  // Someone else's browser can't finish it
  assert.equal((await admin('/api/me/two-factor/finish', { code: codeAt(s.data.secret, Math.floor(Date.now() / 30000)) })).status, 410);
  assert.equal((await mom('/api/me/two-factor/finish', { code: 'abc' })).status, 400);
  const done = await mom('/api/me/two-factor/finish', { code: codeAt(s.data.secret, Math.floor(Date.now() / 30000)) });
  assert.equal(done.status, 200);
  recovery = done.data.recovery;
  assert.equal(new Set(recovery).size, 10);
  for (const c of recovery) assert.match(c, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  assert.equal((await mom('/api/me')).status, 200, 'this browser stays signed in');
  assert.equal((await mom('/api/me/two-factor/start', { password: MOM.password })).status, 409);
});

test('the secret and recovery codes never leave the server again', async () => {
  const all = JSON.stringify([(await mom('/api/me')).data, (await mom('/api/me/two-factor')).data, (await admin('/api/people')).data]);
  assert.ok(!all.includes(user('mom').tfa.secret));
  assert.ok(!all.includes('lastStep') && !all.includes('"recovery"'));
  const file = readFileSync(join(dir, 'signalbox.json'), 'utf8');
  for (const c of recovery) assert.ok(!file.includes(c) && !file.includes(c.replace('-', '')), 'recovery codes are only kept hashed');
  assert.equal((await admin('/api/people')).data.people.find((p) => p.username === 'mom').twoFactor, true);
});

test('signing in asks for a code, and each code works once', async () => {
  const ask = await login(MOM);
  assert.equal(ask.status, 428);
  assert.equal(ask.data.needTfa, true);
  assert.ok(!ask.data.user);
  const bad = await login({ ...MOM, password: 'not-her-password' }, appCode('mom'));
  assert.equal(bad.status, 401);
  assert.equal(bad.data.needTfa, undefined, 'a right code doesn\'t give away that the password was wrong');
  const no = await login(MOM, wrongCode('mom'));
  assert.equal(no.status, 401);
  assert.equal(no.data.needTfa, true);
  auth._resetLockouts();

  const code = appCode('mom');
  const ok = await login(MOM, `${code.slice(0, 3)} ${code.slice(3)}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.username, 'mom');
  assert.equal(ok.data.recoveryLeft, undefined);
  const again = await login(MOM, code);
  assert.equal(again.status, 401);
  assert.match(again.data.error, /used already/);
  assert.equal((await login(ADMIN)).status, 200, 'nobody else is asked');
  auth._resetLockouts();
});

test('a recovery code gets in once, however it\'s typed', async () => {
  const r = await login(MOM, ` ${recovery[0].toLowerCase().replace('-', ' ')} `);
  assert.equal(r.status, 200);
  assert.equal(r.data.recoveryLeft, 9);
  assert.equal((await login(MOM, recovery[0])).status, 401);
  assert.equal((await mom('/api/me/two-factor')).data.recoveryLeft, 9);
  auth._resetLockouts();
});

test('wrong codes lock out like wrong passwords, even sent all at once', async () => {
  const bad = wrongCode('mom');
  const all = await Promise.all(Array.from({ length: 12 }, () => login(MOM, bad)));
  assert.equal(all.filter((r) => r.status === 401).length, 5);
  assert.equal(all.filter((r) => r.status === 429).length, 7);
  assert.equal((await login(MOM, appCode('mom'))).status, 429, 'the right one has to wait too');
  auth._resetLockouts();
  // The password alone doesn't start the count over
  for (let i = 0; i < 4; i++) assert.equal((await login(MOM, bad)).status, 401);
  assert.equal((await login(MOM)).status, 428);
  assert.equal((await login(MOM, bad)).status, 401);
  assert.equal((await login(MOM)).status, 429);
  auth._resetLockouts();
});

test('guessing from many addresses is capped, and a recovery code still works then', async () => {
  const bad = wrongCode('mom');
  for (let i = 0; i < 30; i++) await assert.rejects(auth.verify({ ...MOM, code: bad }, `10.0.0.${i}`), { status: 401 });
  await assert.rejects(auth.verify({ ...MOM, code: appCode('mom') }, '10.0.1.1'), { status: 429 });
  assert.equal((await auth.verify({ ...MOM, code: recovery[1] }, '10.0.1.2')).username, 'mom');
  auth._resetLockouts();
});

test('"Sign in on the TV" asks for the code too, and linked TVs keep working', async () => {
  const tv = client();
  const pair = async () => { const s = (await tv('/api/tv/pair/start', { deviceName: 'Bedroom TV' })).data; return { pairId: s.pairId, poll: s.poll }; };
  const p = await pair();
  const ask = await tv('/api/tv/pair/password', { ...p, ...MOM });
  assert.equal(ask.status, 428);
  assert.equal(ask.data.needTfa, true);
  assert.match(ask.data.error, /Update this app/, 'an older TV app says what to do');
  assert.equal((await tv('/api/tv/pair/password', { ...p, ...MOM, code: '' })).status, 428);
  assert.equal((await tv('/api/tv/pair/password', { ...p, ...MOM, code: wrongCode('mom') })).status, 401);
  assert.equal((await tv('/api/tv/pair/poll', p)).data.status, 'waiting');
  const ok = await tv('/api/tv/pair/password', { ...p, ...MOM, code: appCode('mom') });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.status, 'linked');
  const me = await tv('/api/tv/me', undefined, { Authorization: `Bearer ${ok.data.token}` });
  assert.equal(me.data.user.name, 'Mom');

  // A TV linked before it was turned on
  const p2 = await pair();
  const linked = await tv('/api/tv/pair/password', { ...p2, ...ADMIN });
  assert.equal(linked.status, 200);
  const s = await admin('/api/me/two-factor/start', { password: ADMIN.password });
  assert.equal((await admin('/api/me/two-factor/finish', { code: codeAt(s.data.secret, Math.floor(Date.now() / 30000)) })).status, 200);
  assert.equal((await tv('/api/tv/me', undefined, { Authorization: `Bearer ${linked.data.token}` })).status, 200);
  auth._resetLockouts();
});

test('new recovery codes and turning it off take the password and a code', async () => {
  assert.equal((await mom('/api/me/two-factor/recovery', { password: MOM.password })).status, 400);
  assert.equal((await mom('/api/me/two-factor/recovery', { password: 'nope', code: appCode('mom') })).status, 403);
  const r = await mom('/api/me/two-factor/recovery', { password: MOM.password, code: appCode('mom') });
  assert.equal(r.data.recovery.length, 10);
  assert.equal((await login(MOM, recovery[2])).status, 401, 'the old ones are gone');
  recovery = r.data.recovery;
  assert.equal((await mom('/api/me/two-factor/off', { password: MOM.password, code: wrongCode('mom') })).status, 403);
  assert.equal((await mom('/api/me/two-factor')).data.on, true);
  auth._resetLockouts();
  assert.equal((await mom('/api/me/two-factor/off', { password: MOM.password, code: recovery[0] })).status, 200);
  assert.equal((await login(MOM)).status, 200);
});

test('an admin can turn it off for someone else, but not on, and not their own that way', async () => {
  const s = await mom('/api/me/two-factor/start', { password: MOM.password });
  await mom('/api/me/two-factor/finish', { code: codeAt(s.data.secret, Math.floor(Date.now() / 30000)) });
  const momId = user('mom').id;
  assert.equal((await mom(`/api/people/${user('tanner').id}`, { twoFactor: false })).status, 403);
  assert.equal((await admin(`/api/people/${momId}`, { twoFactor: true })).status, 400);
  assert.equal((await admin(`/api/people/${user('tanner').id}`, { twoFactor: false })).status, 400);
  assert.equal((await admin(`/api/people/${momId}`, { displayName: 'Mom' })).data.person.twoFactor, true, 'other changes leave it alone');
  assert.equal((await admin(`/api/people/${momId}`, { twoFactor: false })).data.person.twoFactor, false);
  assert.equal((await login(MOM)).status, 200);
});

test('the last way back in: a command on the server', async () => {
  const run = (name) => execFileSync(process.execPath, ['src/two-factor-off.js', name], { env: { ...process.env, SB_CONFIG_DIR: dir }, encoding: 'utf8', stdio: 'pipe' });
  const note = join(dir, 'two-factor-off');
  assert.throws(() => run('nobody'), /Nobody has the username/);
  assert.throws(() => run('mom'), /doesn't have two-factor/);
  assert.match(run('Tanner'), /within the next hour/);
  assert.equal((await login({ ...ADMIN, password: 'not-the-password' })).status, 401, 'the password still counts');
  assert.ok(existsSync(note));
  utimesSync(note, new Date(Date.now() - 2 * 3600000), new Date(Date.now() - 2 * 3600000));
  assert.equal((await login(ADMIN)).status, 428, 'an old note does nothing');
  assert.ok(!existsSync(note));
  run('tanner');
  assert.equal((await login(ADMIN)).status, 200);
  assert.ok(!existsSync(note));
  assert.equal(user('tanner').tfa, undefined);
});

test('a shared demo account can\'t turn it on, so its password keeps being enough', async () => {
  process.env.SB_LOCKED_USERS = 'mom';
  try {
    assert.equal((await mom('/api/me/two-factor')).data.locked, true);
    assert.equal((await mom('/api/me/two-factor/start', { password: MOM.password })).status, 403);
    assert.equal((await login(MOM)).status, 200);
  } finally { delete process.env.SB_LOCKED_USERS; }
});
