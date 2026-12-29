// Proxmox VE: looking after one machine or one node from the Servers card. Charts, snapshots, backups and
// restoring them, cores / memory / disk, moving to another node, storage space, tasks and their logs.
//
// Proxmox does the slow things as tasks. Those calls give back { task: { node, upid } } right away, and the
// page asks GET /api/servers/task about it until it's done, so nothing here waits for a backup to finish.
// Every machine, snapshot, backup, storage and node named in a request is looked up in Proxmox's own lists first.

import { call, clearCaches, overview } from './proxmox.js';
import { explain, form } from './pvecreate.js';
import { num, UpstreamError } from '../util.js';

const NODE = /^[a-zA-Z0-9._-]{1,64}$/;
const UPID = /^UPID:[^\s/]{1,250}$/;
const SNAP = /^[a-zA-Z][a-zA-Z0-9_-]{1,39}$/;
const enc = encodeURIComponent;
const bad = (m, status = 400) => new UpstreamError(m, status);
const list = (r) => (r && Array.isArray(r.data) ? r.data : []);
const safe = (p) => p.catch(() => null);
const HELP = 'What the token may do';

async function pve(path, opts, what) {
  try { return await call(path, opts); } catch (err) { throw explain(err, what, HELP); }
}
const post = (path, params, what, method = 'POST') => pve(path, { method, body: form(params || {}), timeout: 30000 }, what);

/** The machine a request is about, as Proxmox lists it right now. */
async function find(node, type, vmid, { fresh = false } = {}) {
  if (!NODE.test(node) || !['qemu', 'lxc'].includes(type) || !/^\d{1,9}$/.test(String(vmid))) throw bad('Unknown machine');
  if (fresh) clearCaches();
  const o = await overview();
  const g = o.guests.find((x) => x.id === `${node}/${type}/${vmid}`);
  if (!g) throw bad('Proxmox doesn\'t list that machine', 404);
  return { ...g, type, path: `/nodes/${enc(node)}/${type}/${g.vmid}`, all: o };
}

async function findNode(name) {
  if (!NODE.test(name)) throw bad('Unknown node');
  const o = await overview();
  const n = o.nodes.find((x) => x.name === name);
  if (!n) throw bad('Proxmox doesn\'t list that node', 404);
  return { ...n, path: `/nodes/${enc(name)}`, all: o };
}

/** What a started task looks like to the page. Some Proxmox versions finish small things at once and give no task. */
function started(node, r, message) {
  clearCaches();
  const upid = String((r && r.data) || '');
  return { ok: true, message, task: UPID.test(upid) ? { node: upid.split(':')[1] || node, upid } : null };
}
const log = (user, what) => console.log(`[signalbox] ${user && user.username ? user.username : 'an admin'} ${what}`);

/* ── One machine ── */

const DISK = /^(rootfs|mp\d+|(?:scsi|virtio|sata|ide)\d+)$/;

/** Its disks, from its config: "local-lvm:vm-100-disk-0,size=32G" */
function disksOf(c) {
  return Object.entries(c).filter(([k, v]) => DISK.test(k) && typeof v === 'string' && !/media=cdrom/.test(v)).map(([id, v]) => {
    const parts = v.split(',');
    const size = (/^size=(.+)$/.exec(parts.find((x) => x.startsWith('size=')) || '') || [])[1] || '';
    const at = (/^mp=(.+)$/.exec(parts.find((x) => x.startsWith('mp=')) || '') || [])[1] || '';
    // A folder of the node ("/tank/media") isn't a disk Proxmox can grow, back up or snapshot
    const bind = parts[0].startsWith('/');
    return { id, storage: bind ? '' : parts[0].split(':')[0], size, at: id === 'rootfs' ? '/' : at, bind, from: bind ? parts[0] : '' };
  }).sort((a, b) => (b.id === 'rootfs') - (a.id === 'rootfs') || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

async function addresses(g) {
  if (g.status !== 'running') return [];
  const r = await safe(call(`${g.path}/${g.type === 'lxc' ? 'interfaces' : 'agent/network-get-interfaces'}`, { timeout: 4000 }));
  const raw = r && r.data ? (Array.isArray(r.data) ? r.data : r.data.result) : null;
  const out = [];
  for (const i of Array.isArray(raw) ? raw : []) {
    if (!i || /^(lo|docker|br-|veth|virbr)/.test(String(i.name))) continue;
    const ips = Array.isArray(i['ip-addresses']) ? i['ip-addresses'].map((x) => String(x['ip-address'] || '')) : [i.inet, i.inet6].filter(Boolean).map((x) => String(x).split('/')[0]);
    out.push(...ips.filter((x) => x && !/^(fe80|127\.|::1$)/i.test(x)));
  }
  return [...new Set(out)].slice(0, 6);
}

export async function guest(node, type, vmid) {
  const g = await find(node, type, vmid);
  const [cfg, ips, snap] = await Promise.all([
    pve(`${g.path}/config`, {}, 'read its settings'),
    addresses(g),
    safe(call(`${g.path}/feature?feature=snapshot`, { timeout: 5000 })),
  ]);
  const c = (cfg && cfg.data) || {};
  return {
    id: g.id, vmid: g.vmid, node: g.node, type, kind: g.kind, name: g.name, status: g.status, uptime: g.uptime,
    cpuPct: g.cpuPct, memPct: g.memPct, memBytes: g.memBytes, memTotal: g.memTotal,
    // (no cores set = all of them for a container, 1 for a VM)
    cores: (num(c.cores) || (type === 'qemu' ? 1 : 0)) * (num(c.sockets) || 1), sockets: num(c.sockets) || 1, memoryMb: num((/\d+/.exec(String(c.memory || '')) || [])[0]) || (type === 'lxc' ? 512 : 0), swapMb: type === 'lxc' ? num(c.swap) : null,
    onboot: num(c.onboot) === 1, protected: num(c.protection) === 1, locked: c.lock ? String(c.lock) : '',
    notes: String(c.description || '').slice(0, 2000), os: String(c.ostype || ''), disks: disksOf(c), ips,
    canSnapshot: snap && snap.data ? !!num(snap.data.hasFeature) : null,
    moveTo: g.all.nodes.filter((n) => n.online && n.name !== g.node).map((n) => n.name),
    web: g.all.web,
  };
}

/** Cores, memory and starting with Proxmox. */
export async function configure(node, type, vmid, b, user) {
  const g = await find(node, type, vmid);
  const was = await guest(node, type, vmid);
  const set = {};
  if (b.cores !== undefined && Number(b.cores) !== was.cores) {
    const n = Number(b.cores);
    if (!Number.isInteger(n) || n < 1 || n > 512) throw bad('Cores is a whole number from 1 to 512');
    if (n % was.sockets) throw bad(`This VM has ${was.sockets} CPU sockets, so its cores go up in steps of ${was.sockets}`);
    set.cores = n / was.sockets;
  }
  if (b.memoryMb !== undefined && Number(b.memoryMb) !== was.memoryMb) {
    const n = Number(b.memoryMb);
    if (!Number.isInteger(n) || n < 16 || n > 4194304) throw bad('Memory is a whole number of MB, 16 or more');
    set.memory = n;
  }
  if (b.onboot !== undefined && !!b.onboot !== was.onboot) set.onboot = b.onboot ? 1 : 0;
  if (!Object.keys(set).length) return { ok: true, message: 'Nothing changed', restart: false };
  await post(`${g.path}/config`, set, `change ${g.name}`, 'PUT');
  log(user, `changed ${Object.keys(set).join(', ')} of ${g.name} (${g.vmid}) in Proxmox`);
  clearCaches();
  // A container changes while it runs. A VM usually keeps its old cores and memory until it's started again.
  const restart = type === 'qemu' && g.status === 'running' && ('cores' in set || 'memory' in set);
  return { ok: true, message: `Saved ${g.name}`, restart };
}

/** Makes a disk bigger. Proxmox can't make one smaller again. */
export async function grow(node, type, vmid, b, user) {
  const g = await guest(node, type, vmid);
  const d = g.disks.find((x) => x.id === b.disk && !x.bind);
  if (!d) throw bad('Pick one of its disks');
  const gb = Number(b.addGb);
  if (!Number.isInteger(gb) || gb < 1 || gb > 16384) throw bad('Add a whole number of GB, 1 or more');
  const r = await post(`/nodes/${enc(node)}/${type}/${g.vmid}/resize`, { disk: d.id, size: `+${gb}G` }, 'make that disk bigger', 'PUT');
  log(user, `added ${gb} GB to ${d.id} of ${g.name} (${g.vmid})`);
  return started(node, r, `Adding ${gb} GB to ${g.name}`);
}

/** To another node of the cluster. A running container restarts on the way; a running VM moves while it runs. */
export async function move(node, type, vmid, b, user) {
  const g = await find(node, type, vmid, { fresh: true });
  const to = g.all.nodes.find((n) => n.name === b.to && n.online && n.name !== node);
  if (!to) throw bad('Pick another node that\'s online');
  const on = g.status === 'running';
  const r = await post(`${g.path}/migrate`, { target: to.name, ...(type === 'lxc' ? { restart: on ? 1 : undefined } : { online: on ? 1 : undefined, 'with-local-disks': on ? 1 : undefined }) }, `move ${g.name}`);
  log(user, `is moving ${g.name} (${g.vmid}) from ${node} to ${to.name}`);
  return started(node, r, `Moving ${g.name} to ${to.name}`);
}

/* ── Snapshots ── */

export async function snapshots(node, type, vmid) {
  const g = await find(node, type, vmid);
  const rows = list(await pve(`${g.path}/snapshot`, {}, 'list its snapshots'));
  const now = rows.find((s) => s.name === 'current');
  return {
    items: rows.filter((s) => s && s.name && s.name !== 'current').map((s) => ({
      name: String(s.name), note: String(s.description || '').trim().slice(0, 300), at: num(s.snaptime) * 1000, memory: !!num(s.vmstate), latest: !!now && now.parent === s.name,
    })).sort((a, b) => b.at - a.at),
  };
}

export async function snapshot(node, type, vmid, b, user) {
  const g = await find(node, type, vmid);
  const name = String(b.name || '').trim();
  if (!SNAP.test(name) || name === 'current') throw bad('Start the name with a letter, then letters, numbers, - and _ only (2 to 40 characters)');
  const note = String(b.note || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const r = await post(`${g.path}/snapshot`, { snapname: name, description: note, vmstate: type === 'qemu' && b.memory && g.status === 'running' ? 1 : undefined }, 'take that snapshot');
  log(user, `is taking snapshot ${name} of ${g.name} (${g.vmid})`);
  return started(node, r, `Taking a snapshot of ${g.name}`);
}

export async function snapshotAct(node, type, vmid, name, action, user) {
  const g = await find(node, type, vmid, { fresh: true });
  const s = (await snapshots(node, type, vmid)).items.find((x) => x.name === name);
  if (!s) throw bad('That snapshot is gone', 404);
  const p = `${g.path}/snapshot/${enc(s.name)}`;
  if (action === 'delete') {
    const r = await pve(p, { method: 'DELETE', timeout: 30000 }, 'delete that snapshot');
    log(user, `is deleting snapshot ${s.name} of ${g.name} (${g.vmid})`);
    return started(node, r, `Deleting ${s.name}`);
  }
  // It was running, so it should be running afterwards too
  const r = await post(`${p}/rollback`, { start: g.status === 'running' ? 1 : undefined }, 'go back to that snapshot');
  log(user, `is rolling ${g.name} (${g.vmid}) back to ${s.name}`);
  return started(node, r, `Taking ${g.name} back to ${s.name}`);
}

/* ── Backups ── */

const backupStores = async (node) => list(await pve(`/nodes/${enc(node)}/storage?enabled=1&content=backup`, {}, 'list its storage'))
  .filter((s) => s && s.storage && num(s.active) && String(s.content || '').split(',').includes('backup'))
  .map((s) => ({ id: String(s.storage), type: String(s.type || ''), free: num(s.avail), total: num(s.total) }));

export async function backups(node, type, vmid) {
  const g = await find(node, type, vmid);
  const stores = await backupStores(node);
  const errors = [];
  const [found, missing] = await Promise.all([
    Promise.all(stores.map(async (s) => {
      try { return list(await pve(`/nodes/${enc(node)}/storage/${enc(s.id)}/content?content=backup&vmid=${g.vmid}`, { timeout: 15000 }, `list the backups on ${s.id}`)).map((x) => ({ ...x, storage: s.id })); } catch (err) { errors.push(err.message); return []; }
    })),
    safe(call('/cluster/backup-info/not-backed-up', { timeout: 6000 })),
  ]);
  return {
    stores, errors,
    // null = Proxmox wouldn't say
    scheduled: missing && Array.isArray(missing.data) ? !missing.data.some((x) => num(x.vmid) === g.vmid) : null,
    items: found.flat().filter((x) => x && x.volid && num(x.vmid) === g.vmid).map((x) => ({
      volid: String(x.volid), storage: x.storage, at: num(x.ctime) * 1000, size: num(x.size), note: String(x.notes || '').trim().slice(0, 300),
      protected: !!num(x.protected), verified: x.verification && x.verification.state ? String(x.verification.state) : '',
    })).sort((a, b) => b.at - a.at).slice(0, 100),
  };
}

export async function backup(node, type, vmid, b, user) {
  const g = await find(node, type, vmid);
  const s = (await backupStores(node)).find((x) => x.id === b.storage);
  if (!s) throw bad('Pick a storage that can hold backups');
  const mode = ['snapshot', 'suspend', 'stop'].includes(b.mode) ? b.mode : 'snapshot';
  // remove=0: a backup by hand never pushes out an older one
  const r = await post(`/nodes/${enc(node)}/vzdump`, { vmid: g.vmid, storage: s.id, mode, compress: s.type === 'pbs' ? undefined : 'zstd', remove: 0, 'notes-template': '{{guestname}}, made with SignalBox' }, 'start that backup');
  log(user, `is backing up ${g.name} (${g.vmid}) to ${s.id}`);
  return started(node, r, `Backing up ${g.name}`);
}

async function findBackup(node, type, vmid, volid) {
  const x = (await backups(node, type, vmid)).items.find((i) => i.volid === volid);
  if (!x) throw bad('That backup is gone', 404);
  return x;
}

export async function deleteBackup(node, type, vmid, b, user) {
  const x = await findBackup(node, type, vmid, b.volid);
  if (x.protected) throw bad('That backup is protected. Take the protection off in Proxmox first.', 409);
  const r = await pve(`/nodes/${enc(node)}/storage/${enc(x.storage)}/content/${enc(x.volid)}`, { method: 'DELETE', timeout: 30000 }, 'delete that backup');
  log(user, `deleted backup ${x.volid}`);
  return started(node, r, 'Deleting that backup');
}

/** As a new machine next to this one (the default), or over this one, which has to be shut down first. */
export async function restore(node, type, vmid, b, user) {
  const g = await find(node, type, vmid, { fresh: true });
  const x = await findBackup(node, type, vmid, b.volid);
  const over = b.over === true;
  if (over && g.status !== 'stopped') throw bad(`Shut down ${g.name} first`, 409);
  const cfg = await guest(node, type, vmid);
  if (over && cfg.protected) throw bad(`${g.name} is protected. Take the protection off in Proxmox first.`, 409);
  let id = g.vmid;
  if (!over) {
    id = num((await pve('/cluster/nextid', {}, 'find a free ID') || {}).data);
    if (!id) throw bad('Proxmox didn\'t give a free ID', 502);
  }
  // A copy gets its own network address (unique), so the two don't fight over one
  const p = { vmid: id, force: over ? 1 : undefined, unique: over ? undefined : 1 };
  // For a container Proxmox wants to be told which storage; a VM goes back to the ones it was on
  const root = cfg.disks.find((d) => d.id === 'rootfs');
  const r = type === 'lxc'
    ? await post(`/nodes/${enc(node)}/lxc`, { ...p, ostemplate: x.volid, restore: 1, storage: root ? root.storage : undefined }, 'restore that backup')
    : await post(`/nodes/${enc(node)}/qemu`, { ...p, archive: x.volid }, 'restore that backup');
  log(user, `is restoring ${x.volid} ${over ? `over ${g.name}` : 'as a copy'} (${id})`);
  return { ...started(node, r, over ? `Restoring ${g.name}` : `Restoring a copy of ${g.name} as ${id}`), vmid: id };
}

/* ── One node ── */

export async function node(name) {
  const n = await findNode(name);
  const base = { name, online: n.online, uptime: n.uptime, cpuPct: n.cpuPct, cores: n.cores, memPct: n.memPct, memBytes: n.memBytes, memTotal: n.memTotal, web: n.all.web, guests: n.all.guests.filter((g) => g.node === name && g.status === 'running').length };
  if (!n.online) return { ...base, others: n.all.nodes.some((x) => x.online), storages: [], updates: null };
  const [st, stores, upd] = await Promise.all([
    safe(call(`${n.path}/status`)),
    pve(`${n.path}/storage?enabled=1`, {}, 'list its storage'),
    safe(call(`${n.path}/apt/update`, { timeout: 6000 })),
  ]);
  const s = (st && st.data) || {};
  return {
    ...base,
    version: String(s.pveversion || '').split('/')[1] || '', kernel: String((s['current-kernel'] && s['current-kernel'].release) || s.kversion || '').slice(0, 80),
    cpu: String((s.cpuinfo && s.cpuinfo.model) || ''), load: Array.isArray(s.loadavg) ? s.loadavg.map(Number) : [],
    swap: s.swap && num(s.swap.total) ? { used: num(s.swap.used), total: num(s.swap.total) } : null,
    storages: list(stores).filter((x) => x && x.storage).map((x) => ({ id: String(x.storage), type: String(x.type || ''), active: !!num(x.active), shared: !!num(x.shared), used: num(x.used), free: num(x.avail), total: num(x.total), pct: num(x.total) ? Math.round((num(x.used) / num(x.total)) * 1000) / 10 : 0, holds: String(x.content || '').split(',').filter(Boolean) })).sort((a, b) => a.id.localeCompare(b.id)),
    // null = the token may not see them
    updates: upd && Array.isArray(upd.data) ? upd.data.map((u) => ({ name: String(u.Package || ''), from: String(u.OldVersion || ''), to: String(u.Version || '') })).slice(0, 300) : null,
  };
}

const POWER = { reboot: 'Rebooting', shutdown: 'Shutting down' };
export async function nodePower(name, action, user) {
  const n = await findNode(name);
  if (action === 'wake') {
    if (n.online) throw bad(`${name} is already on`, 409);
    await post(`${n.path}/wakeonlan`, {}, `wake ${name}`);
    log(user, `sent a wake-up call to ${name}`);
    return { ok: true, message: `Sent ${name} a wake-up call` };
  }
  if (!POWER[action]) throw bad('Unknown action');
  if (!n.online) throw bad(`${name} is offline`, 409);
  await post(`${n.path}/status`, { command: action }, `${action === 'reboot' ? 'reboot' : 'shut down'} ${name}`);
  log(user, `is ${POWER[action].toLowerCase()} the Proxmox node ${name}`);
  clearCaches();
  return { ok: true, message: `${POWER[action]} ${name}` };
}

/* ── Charts ── */

const FRAMES = new Set(['hour', 'day', 'week', 'month', 'year']);

/** { points: [{ t, cpu, mem, in, out }] }, at most about 90 of them, averaged. Gaps stay gaps (null). */
export async function chart(where, frame) {
  if (!FRAMES.has(frame)) throw bad('Unknown time range');
  const at = where.type ? await find(where.node, where.type, where.vmid) : await findNode(where.node);
  const rows = list(await pve(`${at.path}/rrddata?timeframe=${frame}&cf=AVERAGE`, { timeout: 10000 }, 'read its history')).filter((x) => x && num(x.time)).sort((a, b) => a.time - b.time);
  const size = Math.max(1, Math.ceil(rows.length / 90));
  const avg = (part, get) => { const v = part.map(get).filter((x) => Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const n = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v));
  const points = [];
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    const round = (v, d = 0) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
    points.push({
      t: num(part[part.length - 1].time) * 1000,
      cpu: round(avg(part, (x) => n(x.cpu) * 100), 1), mem: round(avg(part, (x) => n(x.mem ?? x.memused))),
      in: round(avg(part, (x) => n(x.netin))), out: round(avg(part, (x) => n(x.netout))),
    });
  }
  const last = rows[rows.length - 1] || {};
  return { frame, memTotal: num(last.maxmem) || num(last.memtotal) || at.memTotal, points };
}

/* ── Tasks ── */

const NAMES = {
  vzdump: 'Backup', vzsnapshot: 'Snapshot', qmsnapshot: 'Snapshot', vzdelsnapshot: 'Delete a snapshot', qmdelsnapshot: 'Delete a snapshot', vzrollback: 'Go back to a snapshot', qmrollback: 'Go back to a snapshot',
  vzstart: 'Start', qmstart: 'Start', vzstop: 'Force stop', qmstop: 'Force stop', vzshutdown: 'Shut down', qmshutdown: 'Shut down', vzreboot: 'Reboot', qmreboot: 'Reboot', qmreset: 'Reset',
  vzcreate: 'Make a container', qmcreate: 'Make a VM', vzrestore: 'Restore', qmrestore: 'Restore', vzdestroy: 'Delete a container', qmdestroy: 'Delete a VM', qmclone: 'Copy', vzclone: 'Copy',
  vzmigrate: 'Move to another node', qmigrate: 'Move to another node', imgdel: 'Delete a file', imgcopy: 'Upload', download: 'Download', resize: 'Grow a disk', aptupdate: 'Check for updates', aptupgrade: 'Update',
  startall: 'Start everything', stopall: 'Stop everything', vncproxy: 'Console', vncshell: 'Shell', termproxy: 'Terminal', spiceproxy: 'Console', srvreload: 'Reload a service', srvrestart: 'Restart a service', replication: 'Replication',
};
const okay = (s) => s === 'OK' || /^WARNINGS/.test(s);

function viewTask(t, guests) {
  const id = String(t.id || '');
  const g = /^\d+$/.test(id) ? guests.find((x) => x.vmid === Number(id)) : null;
  const end = num(t.endtime) * 1000;
  const status = String(t.status || '');
  return {
    node: String(t.node || ''), upid: String(t.upid || ''), type: String(t.type || ''), title: NAMES[t.type] || String(t.type || 'Task'), about: g ? `${g.name} (${g.vmid})` : id, by: String(t.user || '').slice(0, 80),
    at: num(t.starttime) * 1000, took: end ? Math.max(0, Math.round((end - num(t.starttime) * 1000) / 1000)) : null, state: !end ? 'running' : okay(status) ? (status === 'OK' ? 'ok' : 'warn') : 'failed', error: end && !okay(status) ? status.slice(0, 300) : '',
  };
}

export async function tasks(where, { failed = false } = {}) {
  const at = where.type ? await find(where.node, where.type, where.vmid) : await findNode(where.node);
  const q = new URLSearchParams({ limit: '40', source: 'all', ...(where.type ? { vmid: String(at.vmid) } : {}), ...(failed ? { errors: '1' } : {}) });
  const rows = list(await pve(`/nodes/${enc(where.node)}/tasks?${q}`, {}, 'list its tasks'));
  return { items: rows.filter((t) => t && UPID.test(String(t.upid || ''))).map((t) => viewTask({ ...t, node: t.node || where.node }, at.all.guests)) };
}

/** One task: how it's going, and the end of its log. */
export async function task(nodeName, upid) {
  await findNode(nodeName);
  if (!UPID.test(upid)) throw bad('Unknown task');
  const p = `/nodes/${enc(nodeName)}/tasks/${enc(upid)}`;
  const st = (await pve(`${p}/status`, {}, 'look at that task') || {}).data || {};
  // Logs come a page at a time from the start, and say how long they are: read the end of it
  const first = await safe(call(`${p}/log?start=0&limit=500`));
  let lines = list(first);
  const total = num(first && first.total);
  if (total > 500) lines = list(await safe(call(`${p}/log?start=${total - 500}&limit=500`)));
  const text = lines.map((l) => String((l && l.t) || '').slice(0, 1000)).filter((t) => t !== 'no content');
  const running = st.status !== 'stopped';
  const exit = String(st.exitstatus || '');
  let pct = null;
  if (running) for (const t of text) { const m = /(\d{1,3}(?:\.\d+)?)\s?%/.exec(t); if (m && Number(m[1]) <= 100) pct = Number(m[1]); }
  if (!running) clearCaches();
  const why = text.filter((t) => /error|fail|unable|not enough|no space|can't|cannot/i.test(t)).slice(-1)[0] || exit;
  return { state: running ? 'running' : okay(exit) ? (exit === 'OK' ? 'ok' : 'warn') : 'failed', pct, error: running || okay(exit) ? '' : why.replace(/^(TASK )?ERROR:\s*/, '').slice(0, 300), started: num(st.starttime) * 1000, lines: text };
}

/* ── For the alerts ── */

const CARE = new Set(['vzdump', 'vzrestore', 'qmrestore', 'vzmigrate', 'qmigrate', 'replication']);

/** Backups, restores and moves that failed in the last day, unless the same thing has worked since. Things like a
 *  closed console or a missing update subscription "fail" all the time, so they're left out. */
export async function failedTasks() {
  const [rows, o] = await Promise.all([call('/cluster/tasks'), overview()]);
  const all = list(rows).filter((t) => t && CARE.has(t.type) && num(t.endtime) && UPID.test(String(t.upid || '')));
  const same = (a, b) => a.type === b.type && String(a.id || '') === String(b.id || '') && a.node === b.node;
  const day = Date.now() / 1000 - 86400;
  return all.filter((t) => !okay(String(t.status || '')) && num(t.endtime) > day && !all.some((x) => same(x, t) && num(x.starttime) > num(t.starttime))).map((t) => viewTask(t, o.guests));
}
