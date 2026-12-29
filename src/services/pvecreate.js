// Proxmox VE: making new containers (LXC) and VMs from the Servers card.
//
// The page first asks for the choices (GET /api/servers/new): the next free ID, the bridges, which
// storages can hold disks, templates and ISOs, the container templates already downloaded and the
// ones Proxmox offers to download, and the VM templates that can be cloned. Then it sends the form
// (POST /api/servers/new), which runs as a job because Proxmox does the work as tasks that take from
// a few seconds (a container) to a few minutes (downloading a template, a full clone): the page asks
// how it's going (GET /api/servers/jobs/:id) and shows each step.
//
// Everything sent to Proxmox is checked here first against what Proxmox itself listed, so the form
// can't name a storage, bridge, template or ISO that isn't there.

import { randomBytes } from 'node:crypto';
import { call, clearCaches, overview } from './proxmox.js';
import { num, UpstreamError } from '../util.js';

const NODE = /^[a-zA-Z0-9._-]{1,64}$/;
const STORE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/;
const VOLID = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}:[\w./+@-]{1,250}$/;
const UPID = /^UPID:[^\s/]{1,250}$/;
const HOST = /^(?=.{1,63}$)[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/;
const KEY_LINE = /^(ssh-(rsa|ed25519|dss)|ecdsa-sha2-[\w-]+|sk-[\w@.-]+)\s+[A-Za-z0-9+/=]{20,}(\s+[^\r\n]*)?$/;
const KEEP = 30 * 60000;
const jobs = new Map();

const enc = encodeURIComponent;
export const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();

/** Proxmox's own reason for a refusal, in words that say what to do. */
export function explain(err, what, help = 'Making containers and VMs') {
  const u = err && err.upstream;
  if (!u) return err;
  if (u.status === 403 || /permission check failed/i.test(u.reason)) {
    const m = /\(([^)]+)\)/.exec(u.reason);
    return new UpstreamError(`Proxmox didn't let the API token ${what}${m ? ` (it needs ${m[1].replace(/^(.*), (.*)$/, '$2 on $1')})` : ''}. See "${help}" in the Proxmox VE help page for the permissions.`, 403, u.reason);
  }
  let detail = '';
  try {
    const d = JSON.parse(u.text || '{}');
    if (d && d.errors && typeof d.errors === 'object') detail = Object.entries(d.errors).map(([k, v]) => `${k}: ${String(v).trim()}`).join('; ');
  } catch { /* not JSON */ }
  const reason = detail || u.reason || `answered ${u.status}`;
  return new UpstreamError(`Proxmox couldn't ${what}: ${reason.slice(0, 300)}`, u.status >= 500 ? 502 : 400, u.reason);
}

async function pve(path, opts, what) {
  try { return await call(path, opts); } catch (err) { throw explain(err, what); }
}

const safe = (p) => p.catch(() => null);
const gb = (bytes) => Math.round(num(bytes) / 1073741824);

/** "local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst" → "debian-12-standard 12.7-1" */
export function prettyTemplate(volidOrFile) {
  const file = String(volidOrFile).replace(/^[^:]*:(vztmpl|iso)\//, '');
  if (/\.(iso|img)$/i.test(file)) return file.replace(/\.(iso|img)$/i, '');
  return file.replace(/\.(tar\.(gz|xz|zst)|tar|tgz)$/i, '').replace(/_(amd64|arm64|i386)$/, '').replace(/_/, ' ');
}

async function onlineNode(wanted) {
  const o = await overview();
  const online = o.nodes.filter((n) => n.online).map((n) => n.name);
  if (!online.length) throw new UpstreamError('No Proxmox node is online', 409);
  if (wanted && !NODE.test(wanted)) throw new UpstreamError('Unknown node', 400);
  const node = wanted || online[0];
  if (!online.includes(node)) throw new UpstreamError(`${node} isn't online`, 409);
  return { node, nodes: online, web: o.web };
}

/** Everything the "New container / New VM" form offers, for one node. */
export async function options(wanted) {
  const { node, nodes, web } = await onlineNode(wanted);
  const n = `/nodes/${enc(node)}`;
  const [next, vms, stores, nets, apl, ver] = await Promise.all([
    pve('/cluster/nextid', {}, 'find a free ID'),
    safe(call('/cluster/resources?type=vm')),
    pve(`${n}/storage?enabled=1`, {}, 'list its storage'),
    safe(call(`${n}/network?type=any_bridge`)),
    safe(call(`${n}/aplinfo`, { timeout: 15000 })),
    safe(call('/version')),
  ]);
  const notes = [];
  const storages = ((stores && stores.data) || []).filter((s) => STORE.test(s.storage || '') && s.active !== 0).map((s) => ({
    id: s.storage, type: String(s.type || ''), content: String(s.content || '').split(','), free: gb(s.avail), total: gb(s.total), shared: !!s.shared,
  }));
  const holds = (c) => storages.filter((s) => s.content.includes(c)).map(({ id, type, free, total }) => ({ id, type, free, total }));
  const list = async (c) => {
    const out = await Promise.all(storages.filter((s) => s.content.includes(c)).slice(0, 8).map((s) => safe(call(`${n}/storage/${enc(s.id)}/content?content=${c}`)).then((r) => ((r && r.data) || []).map((x) => ({ ...x, storage: s.id })))));
    return out.flat().filter((x) => VOLID.test(x.volid || ''));
  };
  const [tmpls, isos] = await Promise.all([list('vztmpl'), list('iso')]);
  const templates = tmpls.map((t) => ({ volid: t.volid, name: prettyTemplate(t.volid), storage: t.storage, size: num(t.size) })).sort((a, b) => a.name.localeCompare(b.name));
  const have = new Set(templates.map((t) => t.volid.replace(/^.*\//, '')));
  const downloads = ((apl && apl.data) || [])
    .filter((a) => a.type === 'lxc' && a.section === 'system' && /^[\w.+-]{1,200}$/.test(a.template || '') && !have.has(a.template))
    .map((a) => ({ template: a.template, name: String(a.headline || prettyTemplate(a.template)).slice(0, 120), os: String(a.os || '') }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!apl) notes.push('Proxmox didn\'t share its list of downloadable templates, so only the ones already downloaded are offered.');
  const bridges = ((nets && nets.data) || []).map((b) => String(b.iface || '')).filter((b) => /^[\w.-]{1,32}$/.test(b)).sort();
  if (!nets) notes.push('The API token can\'t read the network settings (Sys.Audit), so type the bridge yourself if it isn\'t vmbr0.');
  const clones = ((vms && vms.data) || []).filter((v) => v.type === 'qemu' && v.template && v.node === node).map((v) => ({ vmid: num(v.vmid), name: String(v.name || `VM ${v.vmid}`) })).sort((a, b) => a.vmid - b.vmid);
  const used = ((vms && vms.data) || []).map((v) => num(v.vmid));
  const major = Number(String((ver && ver.data && ver.data.version) || '0').split('.')[0]) || 0;
  return {
    node, nodes, nextId: num(next && next.data) || 100, used,
    bridges: bridges.length ? bridges : ['vmbr0'], bridgesKnown: bridges.length > 0,
    storages: { rootdir: holds('rootdir'), images: holds('images'), vztmpl: holds('vztmpl'), iso: holds('iso') },
    templates, downloads, isos: isos.map((i) => ({ volid: i.volid, name: prettyTemplate(i.volid), storage: i.storage, size: num(i.size) })).sort((a, b) => a.name.localeCompare(b.name)),
    clones, pveMajor: major, notes, web,
  };
}

/* ── Checking the form ── */

const int = (v, lo, hi, what) => {
  const x = Number(v);
  if (!Number.isInteger(x) || x < lo || x > hi) throw new UpstreamError(`${what} should be a whole number from ${lo} to ${hi}`, 400);
  return x;
};
function ipv4(v) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
  return !!m && m.slice(1).every((x) => Number(x) <= 255);
}
function network(b, bridges, known) {
  const bridge = String(b.bridge || 'vmbr0');
  if (!/^[\w.-]{1,32}$/.test(bridge) || (known && !bridges.includes(bridge))) throw new UpstreamError('Pick a network bridge Proxmox listed', 400);
  const vlan = b.vlan === undefined || b.vlan === '' || b.vlan === null ? null : int(b.vlan, 1, 4094, 'The VLAN tag');
  return { bridge, vlan };
}
function address(b) {
  const ip = String(b.ip || 'dhcp').trim();
  if (ip === 'dhcp') return { ip: 'dhcp', gw: '' };
  const [a, p] = ip.split('/');
  if (!ipv4(a) || !/^\d{1,2}$/.test(p || '') || Number(p) < 1 || Number(p) > 32) throw new UpstreamError('Type the address with its prefix, like 192.168.1.50/24, or pick DHCP', 400);
  const gw = String(b.gw || '').trim();
  if (gw && !ipv4(gw)) throw new UpstreamError('The gateway should be an address like 192.168.1.1', 400);
  return { ip, gw };
}
function sshKeys(v) {
  const text = String(v || '').replace(/\r/g, '').trim();
  if (!text) return '';
  if (text.length > 8192) throw new UpstreamError('That\'s too many SSH keys', 400);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.every((l) => KEY_LINE.test(l))) throw new UpstreamError('Paste public SSH keys, one per line, like "ssh-ed25519 AAAA… you@laptop"', 400);
  return `${lines.join('\n')}\n`;
}
function storeFrom(list, id, what) {
  const s = list.find((x) => x.id === id);
  if (!s) throw new UpstreamError(`Pick a storage that can hold ${what}`, 400);
  return s.id;
}

/** The form, checked against what Proxmox listed. Returns a plan: the steps the job will run. */
export async function plan(b) {
  const type = b && b.type === 'qemu' ? 'qemu' : b && b.type === 'lxc' ? 'lxc' : null;
  if (!type) throw new UpstreamError('Pick a container or a VM', 400);
  const o = await options(String(b.node || ''));
  const vmid = int(b.vmid, 100, 999999999, 'The ID');
  if (o.used.includes(vmid)) throw new UpstreamError(`ID ${vmid} is taken. ${o.nextId} is free.`, 409);
  const name = String(b.name || '').trim();
  if (!HOST.test(name)) throw new UpstreamError('Name it with letters, numbers and dashes (like "media-box")', 400);
  const cores = int(b.cores, 1, 512, 'CPU cores');
  const memory = int(b.memory, type === 'lxc' ? 16 : 64, 4194304, 'Memory (MB)');
  const net = network(b, o.bridges, o.bridgesKnown);
  const onboot = b.onboot ? 1 : 0;
  const start = !!b.start;
  const base = { node: o.node, type, vmid, name, start };
  const tag = net.vlan ? `,tag=${net.vlan}` : '';

  if (type === 'lxc') {
    const disk = int(b.disk, 1, 65536, 'Disk size (GB)');
    const storage = storeFrom(o.storages.rootdir, String(b.storage || ''), 'container disks');
    const swap = int(b.swap ?? 512, 0, 1048576, 'Swap (MB)');
    const addr = address(b);
    const password = String(b.password || '');
    if (password && (password.length < 5 || password.length > 128 || /[\r\n]/.test(password))) throw new UpstreamError('The root password should be 5 to 128 characters', 400);
    const keys = sshKeys(b.sshKeys);
    if (!password && !keys) throw new UpstreamError('Set a root password or add an SSH key, or you won\'t be able to sign in to it', 400);
    let ostemplate = String(b.template || '');
    let download = null;
    if (b.download) {
      const file = String(b.download);
      if (!o.downloads.some((d) => d.template === file)) throw new UpstreamError('Proxmox doesn\'t offer that template', 400);
      const to = storeFrom(o.storages.vztmpl, String(b.templateStorage || (o.storages.vztmpl[0] || {}).id || ''), 'templates');
      download = { storage: to, template: file };
      ostemplate = `${to}:vztmpl/${file}`;
    } else if (!o.templates.some((t) => t.volid === ostemplate)) throw new UpstreamError('Pick a template', 400);
    const net0 = `name=eth0,bridge=${net.bridge}${tag},ip=${addr.ip}${addr.gw ? `,gw=${addr.gw}` : ''}${b.firewall === false ? '' : ',firewall=1'}`;
    const params = {
      vmid, hostname: name, ostemplate, rootfs: `${storage}:${disk}`, cores, memory, swap, net0, onboot,
      unprivileged: b.privileged ? 0 : 1, features: b.nesting === false ? undefined : 'nesting=1',
      password: password || undefined, 'ssh-public-keys': keys || undefined,
      description: 'Made with SignalBox',
    };
    return { ...base, download, params, nesting: params.features != null, os: prettyTemplate(ostemplate) };
  }

  // A VM: a fresh one (with an ISO in its CD drive, or none) or a full clone of a template
  const storage = storeFrom(o.storages.images, String(b.storage || ''), 'VM disks');
  const net0Model = b.os === 'windows' ? 'e1000e' : 'virtio';
  const net0 = `${net0Model},bridge=${net.bridge}${tag}${b.firewall === false ? '' : ',firewall=1'}`;
  if (b.clone !== undefined && b.clone !== null && b.clone !== '') {
    const from = o.clones.find((c) => c.vmid === Number(b.clone));
    if (!from) throw new UpstreamError('Pick a template to clone', 400);
    return { ...base, clone: { from: from.vmid, fromName: from.name, storage }, config: { cores, memory, onboot, net0 }, os: `a copy of ${from.name}` };
  }
  const disk = int(b.disk, 1, 65536, 'Disk size (GB)');
  let iso = 'none';
  if (b.iso) {
    if (!o.isos.some((i) => i.volid === b.iso)) throw new UpstreamError('Pick an ISO Proxmox listed', 400);
    iso = String(b.iso);
  }
  const os = ['linux', 'windows', 'other'].includes(b.os) ? b.os : 'linux';
  const params = { vmid, name, cores, sockets: 1, memory, net0, onboot, ide2: `${iso},media=cdrom`, description: 'Made with SignalBox' };
  if (os === 'windows') {
    // Windows 11 wants UEFI, Secure Boot keys and a TPM. A SATA disk and an Intel NIC work without the VirtIO drivers.
    Object.assign(params, { ostype: 'win11', machine: 'q35', bios: 'ovmf', efidisk0: `${storage}:1,efitype=4m,pre-enrolled-keys=1`, tpmstate0: `${storage}:1,version=v2.0`, sata0: `${storage}:${disk},discard=on`, boot: 'order=sata0;ide2;net0' });
  } else {
    Object.assign(params, { ostype: os === 'linux' ? 'l26' : 'other', scsihw: 'virtio-scsi-single', scsi0: `${storage}:${disk},iothread=1,discard=on`, boot: 'order=scsi0;ide2;net0' });
    if (os === 'linux' && b.agent !== false) params.agent = 'enabled=1';
  }
  if (o.pveMajor >= 8) params.cpu = 'x86-64-v2-AES';
  return { ...base, params, os: iso === 'none' ? 'no install disc' : prettyTemplate(iso) };
}

/* ── Running it ── */

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Waits for a Proxmox task (its UPID) to finish. Throws with the task's own error if it failed. */
async function waitTask(node, upid, { timeout = 10 * 60000, what = 'finish', every = 1500 } = {}) {
  if (!UPID.test(String(upid || ''))) return; // some calls finish at once and return nothing
  const until = Date.now() + timeout;
  for (;;) {
    const st = await safe(call(`/nodes/${enc(node)}/tasks/${enc(upid)}/status`));
    const d = (st && st.data) || {};
    if (d.status === 'stopped') {
      const exit = String(d.exitstatus || '');
      if (exit === 'OK' || /^WARNINGS/.test(exit)) return;
      const log = await safe(call(`/nodes/${enc(node)}/tasks/${enc(upid)}/log?start=0&limit=500`));
      const lines = ((log && log.data) || []).map((l) => String(l.t || '')).filter((t) => t && t !== 'TASK ERROR: ' + exit);
      const why = lines.filter((t) => /error|fail|unable|not enough|no space|exists/i.test(t)).slice(-2).join(' · ') || exit;
      throw new UpstreamError(`Proxmox couldn't ${what}: ${why.replace(/^TASK ERROR:\s*/, '').slice(0, 300)}`, 502);
    }
    if (Date.now() > until) throw new UpstreamError(`Proxmox is still working on it after ${Math.round(timeout / 60000)} minutes. Check its task log.`, 504);
    await sleep(every);
  }
}

function prune() {
  const now = Date.now();
  for (const [id, j] of jobs) if (j.finished && now - j.finished > KEEP) jobs.delete(id);
}

/** What the page sees of a job. */
const view = (j) => ({ id: j.id, state: j.state, node: j.node, type: j.type, vmid: j.vmid, name: j.name, steps: j.steps.map((s) => ({ text: s.text, state: s.state })), error: j.error, notes: j.notes, elapsed: Math.round(((j.finished || Date.now()) - j.started) / 1000) });

/** Starts making it. Returns the job right away; GET /api/servers/jobs/:id says how it's going. */
export async function create(b, user) {
  prune();
  if ([...jobs.values()].filter((j) => j.state === 'running').length >= 3) throw new UpstreamError('Three are already being made. Wait for one to finish.', 429);
  const p = await plan(b || {});
  const kindWord = p.type === 'lxc' ? 'container' : 'VM';
  const steps = [];
  if (p.download) steps.push({ key: 'download', text: `Download ${prettyTemplate(p.download.template)} to ${p.download.storage}`, state: 'wait' });
  steps.push({ key: 'make', text: p.clone ? `Copy ${p.clone.fromName} as ${p.name} (${p.vmid})` : `Make ${kindWord} ${p.name} (${p.vmid}) from ${p.os}`, state: 'wait' });
  if (p.clone) steps.push({ key: 'config', text: `Set ${p.config.cores} cores and ${p.config.memory} MB`, state: 'wait' });
  if (p.start) steps.push({ key: 'start', text: `Start ${p.name}`, state: 'wait' });
  const job = { id: randomBytes(9).toString('base64url'), node: p.node, type: p.type, vmid: p.vmid, name: p.name, state: 'running', steps, error: '', notes: [], started: Date.now(), finished: 0 };
  jobs.set(job.id, job);
  console.log(`[signalbox] ${user && user.username ? user.username : 'an admin'} is making Proxmox ${kindWord} ${p.vmid} (${p.name}) on ${p.node}`);
  run(job, p).catch(() => {});
  return view(job);
}

async function run(job, p) {
  const n = `/nodes/${enc(p.node)}`;
  const step = async (key, fn) => {
    const s = job.steps.find((x) => x.key === key);
    if (!s) return;
    s.state = 'run';
    try { await fn(); s.state = 'ok'; } catch (err) { s.state = 'fail'; throw err; }
  };
  try {
    await step('download', async () => {
      const r = await pve(`${n}/aplinfo`, { method: 'POST', body: form(p.download), timeout: 30000 }, 'download that template');
      await waitTask(p.node, r && r.data, { timeout: 30 * 60000, what: 'download the template', every: 2500 });
    });
    if (p.type === 'lxc') {
      await step('make', async () => {
        let r;
        try {
          r = await pve(`${n}/lxc`, { method: 'POST', body: form(p.params), timeout: 30000 }, 'make the container');
        } catch (err) {
          // Older Proxmox only lets root@pam set container features. Make it without, and say so.
          if (!(p.nesting && /feature/i.test(`${err.message} ${err.detail || ''}`))) throw err;
          r = await pve(`${n}/lxc`, { method: 'POST', body: form({ ...p.params, features: undefined }), timeout: 30000 }, 'make the container');
          job.notes.push('Proxmox didn\'t let the API token turn on nesting, so Docker inside this container may not work. Turn it on in Proxmox under the container\'s Options → Features.');
        }
        await waitTask(p.node, r && r.data, { what: 'make the container' });
      });
    } else if (p.clone) {
      await step('make', async () => {
        const r = await pve(`${n}/qemu/${p.clone.from}/clone`, { method: 'POST', body: form({ newid: p.vmid, name: p.name, full: 1, storage: p.clone.storage, description: 'Made with SignalBox' }), timeout: 30000 }, 'copy that template');
        await waitTask(p.node, r && r.data, { timeout: 30 * 60000, what: 'copy the template', every: 2500 });
      });
      await step('config', async () => {
        await pve(`${n}/qemu/${p.vmid}/config`, { method: 'PUT', body: form(p.config), timeout: 30000 }, 'change the copy\'s cores and memory');
      });
    } else {
      await step('make', async () => {
        const r = await pve(`${n}/qemu`, { method: 'POST', body: form(p.params), timeout: 30000 }, 'make the VM');
        await waitTask(p.node, r && r.data, { what: 'make the VM' });
      });
    }
    clearCaches();
    await step('start', async () => {
      const r = await pve(`${n}/${p.type}/${p.vmid}/status/start`, { method: 'POST', body: '', timeout: 30000 }, `start ${p.name}`);
      await waitTask(p.node, r && r.data, { timeout: 3 * 60000, what: `start ${p.name}` });
    });
    job.state = 'done';
  } catch (err) {
    job.state = 'failed';
    job.error = err.message || 'Something went wrong';
    console.error(`[signalbox] making ${p.vmid} on Proxmox failed: ${job.error}${err.detail ? ` | ${err.detail}` : ''}`);
  } finally {
    job.finished = Date.now();
    clearCaches();
  }
}

export function status(id) {
  const j = jobs.get(String(id));
  if (!j) throw new UpstreamError('That job is gone. Check the Servers card.', 404);
  return view(j);
}
