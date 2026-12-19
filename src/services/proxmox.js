// Proxmox VE: nodes, VMs and containers, and starting / shutting down / rebooting them.
// Uses an API token (Datacenter → Permissions → API Tokens), sent as "PVEAPIToken=user@realm!id=secret".
// Proxmox's own certificate is self-signed, so the first connection pins it (see ../pinned.js).

import { links, need } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';
import { peerCertificate, pinnedRequest, pinTls } from '../pinned.js';
import * as ws from '../ws.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const TOKEN = /^[^\s@!=]+@[^\s@!=]+![^\s@!=]+=[^\s]+$/;
const base = (s) => String(s.url).replace(/\/api2\/json\/?$/, '');

export function call(path, { method = 'GET', body, conn, pin, timeout = 8000, headers } = {}) {
  const s = conn || need('proxmox');
  if (!TOKEN.test(s.key || '')) throw new UpstreamError('Paste the whole token as user@realm!tokenname=secret, like root@pam!signalbox=1234abcd-…', 400);
  return pinnedRequest(`${base(s)}/api2/json${path}`, {
    method, body, timeout, service: 'Proxmox', pin: pin === undefined ? s.pin || null : pin,
    headers: headers || { Authorization: `PVEAPIToken=${s.key}` },
  });
}

/** Test a connection. An untrusted certificate gets pinned (and said so), a trusted one is used as is. */
export async function test(conn) {
  if (conn.pin) { // a saved connection (the health check): only its pinned certificate will do
    const d = await call('/version', { conn, timeout: 6000 });
    return { version: String((d && d.data && d.data.version) || '') };
  }
  let pin = null;
  let v;
  try {
    v = await call('/version', { conn, pin: null, timeout: 6000 });
  } catch (err) {
    if (!err.certError) throw err;
    pin = await peerCertificate(base(conn)).catch(() => { throw new UpstreamError('Proxmox is unreachable', 400); });
    v = await call('/version', { conn, pin, timeout: 6000 });
  }
  const data = v && v.data;
  if (!data || !data.version) throw new UpstreamError('That doesn\'t look like Proxmox VE', 400);
  const notes = pin ? [`Trusted its certificate (SHA-256 ${pin.fingerprint.slice(0, 23)}…)`] : [];
  if (conn.consoleUser) {
    try {
      await signIn({ ...conn, pin: pin || conn.pin || null }, { fresh: true });
      notes.push(`Console sign-in works for ${conn.consoleUser}`);
    } catch (err) {
      if (!(err.extra && err.extra.needTfa)) throw err;
      notes.push(`Console sign-in works for ${conn.consoleUser}. It has two-factor sign-in, so the first terminal asks for a code`);
    }
  }
  return { version: String(data.version), ...(pin ? { pin } : {}), ...(notes.length ? { note: notes.join('. ') } : {}) };
}

const pct = (a, b) => (num(b) > 0 ? Math.round((num(a) / num(b)) * 1000) / 10 : 0);

export const overview = remember(5000, async () => {
  const r = await call('/cluster/resources');
  const list = (r && r.data) || [];
  const nodes = list.filter((x) => x.type === 'node').map((n) => ({
    name: n.node, online: n.status === 'online', cpuPct: Math.round(num(n.cpu) * 1000) / 10, cores: num(n.maxcpu),
    memBytes: num(n.mem), memTotal: num(n.maxmem), memPct: pct(n.mem, n.maxmem), diskPct: pct(n.disk, n.maxdisk), uptime: num(n.uptime),
  })).sort((a, b) => a.name.localeCompare(b.name));
  const guests = list.filter((x) => (x.type === 'qemu' || x.type === 'lxc') && !x.template).map((g) => ({
    id: `${g.node}/${g.type}/${g.vmid}`, vmid: num(g.vmid), node: g.node, kind: g.type === 'qemu' ? 'VM' : 'LXC', name: g.name || `${g.type} ${g.vmid}`,
    status: String(g.status || 'unknown'), cpuPct: Math.round(num(g.cpu) * 1000) / 10, memBytes: num(g.mem), memTotal: num(g.maxmem), memPct: pct(g.mem, g.maxmem), uptime: num(g.uptime),
  })).sort((a, b) => (a.status === b.status ? a.vmid - b.vmid : a.status === 'running' ? -1 : 1));
  // Where the Console buttons open Proxmox's own console (its home address, and the remote one if set)
  const web = links('proxmox') || {};
  const strip = (u) => (u ? u.replace(/\/api2\/json\/?$/, '') : '');
  return { nodes, guests, running: guests.filter((g) => g.status === 'running').length, total: guests.length, web: { local: strip(web.local), remote: strip(web.remote) } };
});

const ACTIONS = { start: 'start', shutdown: 'shutdown', reboot: 'reboot' };
const SAID = { start: 'Starting', shutdown: 'Shutting down', reboot: 'Rebooting' };

export async function act(node, type, vmid, action) {
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(node) || !['qemu', 'lxc'].includes(type) || !/^\d{1,9}$/.test(vmid) || !ACTIONS[action]) throw new UpstreamError('Unknown machine or action', 400);
  const o = await overview();
  const g = o.guests.find((x) => x.id === `${node}/${type}/${vmid}`);
  if (!g) throw new UpstreamError('Proxmox doesn\'t list that machine', 404);
  await call(`/nodes/${encodeURIComponent(node)}/${type}/${vmid}/status/${ACTIONS[action]}`, { method: 'POST', body: '' });
  clearCaches();
  return { ok: true, message: `${SAID[action]} ${g.name}` };
}


/* ── Terminals: the node shell and LXC consoles, relayed through SignalBox (see ../term.js) ── */

// Proxmox's terminal is its "termproxy": ask for one (a port and a one-time ticket), then open a
// WebSocket to vncwebsocket, send "user:ticket\n", and wait for "OK". After that the socket carries
// the terminal: output comes back as raw bytes; input goes as "0:<bytes>:<text>", a resize as
// "1:<cols>:<rows>:", and "2" is a keep-alive.
//
// Older Proxmox versions don't accept API tokens for this last step, so an admin can add an optional
// "console sign-in" (a Proxmox user and password, like root@pam). With one saved, terminals sign in
// with it; without one they try the API token.

const SAFE = /^[^\r\n;]{1,4096}$/;
let session = null; // { key, at, ticket, csrf }

// Two-factor (TOTP or a recovery key): Proxmox answers the password with a half ticket ("…!tfa!…"); the
// code goes back with it as "totp:123456". SignalBox never keeps the code or the secret, only the ticket,
// and renews that ticket every 45 minutes (Proxmox lets a valid ticket stand in for the password, with no
// second code) so one code lasts until SignalBox restarts or the console sign-in isn't used for a day.
const RENEW = 45 * 60000;
const IDLE = 24 * 3600000;
let renewTimer = null;

function tfaNeeded(message) {
  return Object.assign(new UpstreamError(message, 428), { extra: { needTfa: true } });
}

async function ticketCall(s, fields) {
  const body = new URLSearchParams(fields).toString();
  try {
    const r = await pinnedRequest(`${base(s)}/api2/json/access/ticket`, { method: 'POST', body, timeout: 8000, service: 'Proxmox', pin: s.pin || null, headers: {} });
    return (r && r.data) || {};
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) return null;
    throw err;
  }
}

async function signIn(s, { fresh = false, tfa = '' } = {}) {
  const key = `${s.url}|${s.consoleUser}|${s.consolePassword}`;
  if (session && session.key !== key) session = null;
  if (!fresh && session && session.full) {
    if (Date.now() - session.at < RENEW) { session.used = Date.now(); return session; }
    await renew().catch(() => {});
    if (session && session.full) { session.used = Date.now(); return session; }
  }
  let d;
  if (tfa && session && session.half && Date.now() - session.at < 5 * 60000) {
    // Second step: the half ticket plus the code
    const code = String(tfa).replace(/\s+/g, '');
    if (!/^[A-Za-z0-9-]{4,64}$/.test(code)) throw tfaNeeded('That code doesn\'t look right. Type the 6 digits from your authenticator app.');
    const kind = /^\d{6,8}$/.test(code) ? 'totp' : 'recovery';
    d = await ticketCall(s, { username: s.consoleUser, password: `${kind}:${code}`, 'tfa-challenge': session.half, 'new-format': '1' });
    if (!d) { session = null; throw tfaNeeded('Proxmox didn\'t accept that code. Try the next one from your authenticator app.'); }
  } else {
    d = await ticketCall(s, { username: s.consoleUser, password: s.consolePassword || '', 'new-format': '1' });
    if (!d) throw new UpstreamError(`Proxmox refused the console sign-in for ${s.consoleUser}. Check the user (with its realm, like root@pam) and password.`, 400);
    if (/!tfa!/.test(d.ticket || '') || d.NeedTFA) {
      if (!SAFE.test(d.ticket || '')) throw new UpstreamError('Proxmox didn\'t sign the console user in', 400);
      session = { key, at: Date.now(), half: d.ticket };
      if (tfa) return signIn(s, { tfa });
      throw tfaNeeded(`${s.consoleUser} has two-factor sign-in. Enter the code from your authenticator app.`);
    }
  }
  if (!SAFE.test(d.ticket || '') || !SAFE.test(d.CSRFPreventionToken || '') || /!tfa!/.test(d.ticket)) throw new UpstreamError('Proxmox didn\'t sign the console user in', 400);
  session = { key, at: Date.now(), used: Date.now(), full: true, ticket: d.ticket, csrf: d.CSRFPreventionToken, s };
  clearInterval(renewTimer);
  renewTimer = setInterval(() => renew().catch(() => {}), RENEW);
  renewTimer.unref?.();
  return session;
}

// A signed-in ticket buys a new one (Proxmox's own web page does the same)
async function renew() {
  if (!session || !session.full) return;
  if (Date.now() - session.used > IDLE) { session = null; clearInterval(renewTimer); return; }
  const d = await ticketCall(session.s, { username: session.s.consoleUser, password: session.ticket });
  if (d && SAFE.test(d.ticket || '') && SAFE.test(d.CSRFPreventionToken || '')) Object.assign(session, { at: Date.now(), ticket: d.ticket, csrf: d.CSRFPreventionToken });
  else if (Date.now() - session.at > 2 * 3600000) session = null; // it ran out: the next terminal asks for a code
}

/** Before a terminal opens: signs the console user in (with the two-factor code if it needs one). Nothing to do without a console sign-in. */
export async function consoleReady(tfa) {
  const s = need('proxmox');
  if (!(s.consoleUser && s.consolePassword)) return;
  await signIn(s, { tfa: tfa ? String(tfa).slice(0, 80) : '' });
}

/** Is this a terminal SignalBox can open? Returns a description of it. */
export async function consoleTarget(body) {
  const node = String((body && body.node) || '');
  const type = String((body && body.type) || '');
  const vmid = String((body && body.vmid) || '');
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(node) || !['node', 'lxc'].includes(type) || (type === 'lxc' && !/^\d{1,9}$/.test(vmid))) throw new UpstreamError('Unknown terminal', 400);
  clearCaches();
  const o = await overview();
  if (type === 'node') {
    const n = o.nodes.find((x) => x.name === node);
    if (!n) throw new UpstreamError('Proxmox doesn\'t list that node', 404);
    if (!n.online) throw new UpstreamError(`${node} is offline`, 409);
    return { node, type, vmid: '', title: `${node} shell`, path: `/nodes/${encodeURIComponent(node)}` };
  }
  const g = o.guests.find((x) => x.id === `${node}/lxc/${vmid}`);
  if (!g) throw new UpstreamError('Proxmox doesn\'t list that container', 404);
  if (g.status !== 'running') throw new UpstreamError(`${g.name} isn't running. Start it first.`, 409);
  return { node, type, vmid, title: `${g.name} (${vmid})`, path: `/nodes/${encodeURIComponent(node)}/lxc/${vmid}` };
}

/**
 * Opens a terminal on Proxmox. Returns { conn, onData(fn) }: conn.send() takes Proxmox's own input
 * format; onData gets the terminal's output, starting after the "OK".
 */
export async function openConsole(target) {
  const s = need('proxmox');
  const login = !!(s.consoleUser && s.consolePassword);
  let auth;
  let postAuth;
  if (login) {
    const ses = await signIn(s);
    auth = { Cookie: `PVEAuthCookie=${ses.ticket}` };
    postAuth = { ...auth, CSRFPreventionToken: ses.csrf };
  } else {
    auth = { Authorization: `PVEAPIToken=${s.key}` };
    postAuth = auth;
  }
  let tp;
  try {
    tp = await call(`${target.path}/termproxy`, { method: 'POST', body: '', headers: postAuth, timeout: 15000 });
  } catch (err) {
    if (login && /answered 401/.test(err.message)) session = null;
    if (/answered 40[13]/.test(err.message)) {
      throw new UpstreamError(`Proxmox said no. ${login ? `${s.consoleUser}` : 'The API token'} needs the ${target.type === 'node' ? 'Sys.Console permission on the node' : 'VM.Console permission on the container'}.`, 403);
    }
    throw err;
  }
  const d = (tp && tp.data) || {};
  if (!/^\d{1,5}$/.test(String(d.port)) || !SAFE.test(d.ticket || '') || !SAFE.test(d.user || '')) throw new UpstreamError('Proxmox didn\'t open a terminal', 502);
  const u = new URL(`${base(s)}/api2/json${target.path}/vncwebsocket`);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.search = new URLSearchParams({ port: String(d.port), vncticket: d.ticket }).toString();
  const noToken = 'This Proxmox doesn\'t let API tokens open terminals. Add a console sign-in (a Proxmox user like root@pam and its password) in Settings → Services → Proxmox VE, or use Proxmox\'s own console for now.';
  let conn;
  try {
    conn = await ws.connect(u.toString(), { headers: auth, protocol: 'binary', tlsOptions: s.pin && u.protocol === 'wss:' ? pinTls(s.pin) : {}, timeout: 10000 });
  } catch (err) {
    if (/certificate changed/.test(err.message)) throw new UpstreamError('Proxmox\'s certificate isn\'t the one SignalBox trusted when it was connected. If you replaced it, save Proxmox VE again in Settings → Services.', 502);
    if (err.status === 401 || err.status === 403) throw new UpstreamError(login ? `Proxmox refused the terminal for ${s.consoleUser}` : noToken, 403);
    throw new UpstreamError(`Proxmox's terminal ${/timed out/.test(err.message) ? 'timed out' : 'is unreachable'}`, 504, err.message);
  }
  conn.send(`${d.user}:${d.ticket}\n`);
  // Hold everything until the caller listens, so nothing that arrives with the "OK" is lost
  const early = [];
  let sink = null;
  let ok = false;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { conn.close(); reject(new UpstreamError('Proxmox\'s terminal didn\'t answer', 504)); }, 10000);
    conn.on('message', (data) => {
      let b = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
      if (!ok) {
        if (b.length < 2 || b[0] !== 79 || b[1] !== 75) { clearTimeout(timer); conn.close(); return reject(new UpstreamError('Proxmox refused the terminal', 403)); }
        ok = true;
        clearTimeout(timer);
        b = b.subarray(2);
        resolve();
        if (!b.length) return;
      }
      if (sink) sink(b); else early.push(b);
    });
    conn.on('close', () => {
      if (ok) return;
      clearTimeout(timer);
      reject(new UpstreamError(login ? `Proxmox closed the terminal. Check that ${s.consoleUser} may open it.` : noToken, 403));
    });
  });
  return { conn, onData(fn) { sink = fn; early.splice(0).forEach(fn); } };
}
