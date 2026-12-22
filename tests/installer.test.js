// The Proxmox install script, run against a pretend Proxmox host (fake-pve.sh). Nothing real is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../deploy/proxmox/signalbox-lxc.sh', import.meta.url));
const fake = fileURLToPath(new URL('./fake-pve.sh', import.meta.url));

function install(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sb-installer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  const media = join(dir, 'media');
  mkdirSync(bin);
  mkdirSync(media);
  for (const name of ['id', 'sleep', 'hostname', 'uname', 'timedatectl', 'dpkg', 'nproc', 'ip', 'pveversion', 'pvesh', 'pvesm', 'pveam', 'pct']) {
    copyFileSync(fake, join(bin, name));
    chmodSync(join(bin, name), 0o755);
  }
  const vars = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v === 'MEDIA' ? media : v]));
  const r = spawnSync('bash', [script], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000,
    env: { PATH: `${bin}:${process.env.PATH}`, FAKE_DIR: dir, YES: '1', GPU: 'no', ...vars },
  });
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  return { code: r.status, out: r.stdout, err: r.stderr, calls: read('calls'), compose: read('docker-compose.yml'), update: read('signalbox-update'), media };
}

test('default install makes the container and shows the address and setup code', (t) => {
  const r = install(t);
  assert.equal(r.code, 0, r.err);
  const create = r.calls.split('\n').find((l) => l.startsWith('pct create'));
  assert.match(create, /^pct create 111 local:vztmpl\/debian-13-standard_13\.1-2_amd64\.tar\.zst /);
  assert.match(create, /--hostname signalbox --cores 2 --memory 2048 --swap 512 --rootfs local:8 --net0 name=eth0,bridge=vmbr0,ip=dhcp --unprivileged 1 --features nesting=1,keyctl=1/);
  assert.doesNotMatch(create, /--mp0|--nameserver/);
  assert.match(r.out, /Using Default Install on node pve/);
  assert.match(r.out, /http:\/\/192\.168\.1\.209:1111/);
  assert.match(r.out, /1234 5678/);
  assert.match(r.compose, /- "1111:1111"/);
  assert.match(r.compose, /# - \/mnt\/media:\/media:ro/);
  assert.match(r.update, /docker compose pull/);
  assert.match(r.calls, /autologin root/);
  assert.ok(!r.out.includes('\x1b'), 'no color codes when it is not a terminal');
});

test('settings given up front reach Proxmox and the compose file', (t) => {
  const r = install(t, {
    CTID: '120', HOSTNAME_: 'tv-box', CORES: '4', MEMORY: '4096', DISK: '20', STORAGE: 'storage', IP: '192.168.1.140/24', GW: '192.168.1.254',
    IP6: 'auto', VLAN: '30', DNS: '1.1.1.1', TZ_: 'Europe/London', SB_PORT: '8080', MEDIA_DIR: 'MEDIA', CONSOLE: 'no',
  });
  assert.equal(r.code, 0, r.err);
  assert.match(r.calls, /pct create 120 .*--hostname tv-box --cores 4 --memory 4096 .*--rootfs storage:20 --net0 name=eth0,bridge=vmbr0,ip=192\.168\.1\.140\/24,gw=192\.168\.1\.254,ip6=auto,tag=30 /);
  assert.ok(r.calls.includes(`--nameserver 1.1.1.1 --mp0 ${r.media},mp=/mnt/media,ro=1`));
  assert.match(r.calls, /--timezone Europe\/London/);
  assert.match(r.compose, /- "8080:1111"/);
  assert.match(r.compose, /- TZ=Europe\/London/);
  assert.match(r.compose, /\n {6}- \/mnt\/media:\/media:ro/);
  assert.doesNotMatch(r.calls, /autologin/);
});

test('a bad setting stops it before anything is made', (t) => {
  for (const [name, value, why] of [
    ['CTID', '105', /already used/], ['CTID', '7', /100 or higher/], ['HOSTNAME_', 'my box', /letters, numbers/], ['CORES', '64', /only has 8/],
    ['DISK', '1', /at least 4/], ['STORAGE', 'offline', /isn't an active storage/], ['IP', '192.168.1.140', /with its mask/], ['IP', '192.168.1.999/24', /with its mask/],
    ['VLAN', '5000', /1 to 4094/], ['TZ_', 'Chicago', /isn't a time zone/], ['MEDIA_DIR', '/no/such/folder', /isn't a folder/], ['SB_PORT', '99999', /1 to 65535/],
  ]) {
    const r = install(t, { [name]: value });
    assert.equal(r.code, 1, `${name}=${value}`);
    assert.match(r.err, why);
    assert.equal(r.calls, '', `${name}=${value} should not reach pct`);
  }
});

test('when a step fails it says why and how to clean up', (t) => {
  const docker = install(t, { FAKE_FAIL: 'get.docker.com' });
  assert.equal(docker.code, 1);
  assert.match(docker.err, /it broke on purpose/);
  assert.match(docker.err, /Docker didn't install/);
  assert.match(docker.err, /pct stop 111; pct destroy 111/);
  assert.doesNotMatch(docker.calls, /^pct destroy/m, 'never removes anything by itself');

  const create = install(t, { FAKE_FAIL: 'pct create' });
  assert.equal(create.code, 1);
  assert.match(create.err, /couldn't create the container/);
  assert.doesNotMatch(create.err, /pct destroy/, 'there is nothing to remove yet');

  const push = install(t, { FAKE_FAIL: 'pct push' }); // a step with no message of its own
  assert.equal(push.code, 1);
  assert.match(push.err, /Stopped at line \d+/);
  assert.match(push.err, /pct destroy 111/);
});

test('it downloads the template when the host does not have it', (t) => {
  const r = install(t, { FAKE_TEMPLATE: 'debian-12-standard_12.12-1_amd64' });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\[downloaded\]/);
});
