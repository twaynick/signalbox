// Compose stacks: Dockge and Komodo on one Stacks card. Every stack, running or not, which server it's
// on (Komodo), and Start / Stop / Restart.
//
// Dockge has no REST API, only the Socket.IO connection its own web page uses. SignalBox speaks just
// enough of that (Engine.IO v4 over a WebSocket) to sign in, read the stack list and press the buttons.
// Komodo has a plain HTTP API with an API key and secret.

import { byId, links, need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';
import * as ws from '../ws.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());
export const IDS = ['dockge', 'komodo'];
export const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/* ---------- Dockge (Socket.IO) ---------- */

/**
 * Open a Socket.IO session to Dockge, sign in, and hand back helpers:
 * emit(event, ...args) → the server's answer (ack), and stacks() → the stack list it pushes after sign-in.
 */
async function dockgeSession(s, timeout = 10000) {
  const url = `${String(s.url).replace(/^http/i, 'ws').replace(/\/+$/, '')}/socket.io/?EIO=4&transport=websocket`;
  let c;
  try {
    c = await ws.connect(url, { timeout });
  } catch (err) {
    if (err.status === 404 || err.status === 400) throw new UpstreamError('That doesn\'t look like Dockge (it\'s usually port 5001)', 400);
    if (err.status) throw new UpstreamError(`Dockge answered ${err.status}`, 502);
    throw new UpstreamError(`Dockge ${/timed out/.test(err.message) ? 'timed out' : 'is unreachable'}`, 504);
  }
  let ackId = 0;
  const acks = new Map();
  let listWaiters = [];
  let list = null;
  let agent = false; // Dockge 1.4+ wraps events as "agent", <event>, ...
  let connected;
  const ready = new Promise((r) => { connected = r; });
  const timer = setTimeout(() => c.close(), timeout + 20000);
  c.on('message', (text, binary) => {
    if (binary || typeof text !== 'string') return;
    if (text === '2') return c.send('3'); // Engine.IO ping
    if (text.startsWith('0')) return c.send('40'); // open → join the default namespace
    if (text.startsWith('40')) return connected();
    const ack = /^43(\d+)(\[[\s\S]*)$/.exec(text);
    if (ack) {
      const w = acks.get(Number(ack[1]));
      acks.delete(Number(ack[1]));
      if (w) { try { w(JSON.parse(ack[2])[0]); } catch { w(null); } }
      return;
    }
    if (text.startsWith('42')) {
      let ev;
      try { ev = JSON.parse(text.replace(/^42\d*/, '')); } catch { return; }
      if (ev[0] === 'agent' && ev[1] === 'stackList') { agent = true; list = ev[2]; } else if (ev[0] === 'stackList') list = ev[1];
      else return;
      listWaiters.forEach((f) => f());
      listWaiters = [];
    }
  });
  c.on('close', () => { clearTimeout(timer); for (const w of acks.values()) w(null); acks.clear(); listWaiters.forEach((f) => f()); });
  const emit = (event, ...args) => new Promise((resolve) => {
    ackId += 1;
    acks.set(ackId, resolve);
    c.send(`42${ackId}${JSON.stringify([event, ...args])}`);
    setTimeout(() => { if (acks.delete(ackId)) resolve(null); }, timeout);
  });
  const close = () => { clearTimeout(timer); c.close(); };
  try {
    await Promise.race([ready, new Promise((_, rej) => setTimeout(() => rej(new UpstreamError('Dockge timed out', 504)), timeout))]);
    const r = await emit('login', { username: s.username || '', password: s.password || '', token: '' });
    if (!r) throw new UpstreamError('Dockge didn\'t answer the sign-in', 502);
    if (r.tokenRequired) throw new UpstreamError('That Dockge account uses two-factor sign-in, which SignalBox can\'t do. Use an account without it.', 400);
    if (!r.ok) throw new UpstreamError(/too many|rate/i.test(String(r.msg || '')) ? 'Dockge is limiting sign-ins right now. Wait a minute and try again.' : 'Dockge refused that username and password', 400);
  } catch (err) { close(); throw err; }
  const stacks = () => (list ? Promise.resolve(list) : new Promise((resolve) => {
    const t = setTimeout(() => resolve(list), timeout);
    listWaiters.push(() => { clearTimeout(t); resolve(list); });
  }));
  const act = (event, name) => (agent ? emit('agent', '', event, name) : emit(event, name));
  return { stacks, act, close };
}

// Dockge's stack status numbers (common/util-common.ts)
const DOCKGE_STATUS = { 1: 'draft', 2: 'stopped', 3: 'running', 4: 'stopped' };

export async function testDockge(conn) {
  const sess = await dockgeSession(conn, 8000);
  try {
    const l = await sess.stacks();
    const n = l && l.stackList ? Object.keys(l.stackList).length : 0;
    return { version: '', note: `${n} ${n === 1 ? 'stack' : 'stacks'}` };
  } finally { sess.close(); }
}

async function dockge() {
  const sess = await dockgeSession(need('dockge'));
  try {
    const l = await sess.stacks();
    if (!l || l.ok === false) throw new UpstreamError('Dockge didn\'t send its stack list', 502);
    return Object.values(l.stackList || {}).filter((x) => x && NAME.test(String(x.name || ''))).map((x) => ({
      id: String(x.name), name: String(x.name), server: '', state: DOCKGE_STATUS[num(x.status)] || 'unknown', managed: x.isManagedByDockge !== false,
    }));
  } finally { sess.close(); }
}

/* ---------- Komodo (HTTP, API key + secret) ---------- */

async function komodoCall(kind, type, params = {}, conn = null, timeout = 10000) {
  const s = conn || need('komodo');
  const headers = { 'X-Api-Key': s.username || '', 'X-Api-Secret': s.password || '' };
  try {
    return await request(`${s.url}/${kind}/${type}`, { method: 'POST', body: params, headers, timeout, service: 'Komodo' });
  } catch (err) {
    if (!/answered (404|405)/.test(err.message)) throw err;
    // Older Komodo takes { type, params } on /read and /execute
    return request(`${s.url}/${kind}`, { method: 'POST', body: { type, params }, headers, timeout, service: 'Komodo' });
  }
}

export async function testKomodo(conn) {
  let v;
  try {
    v = await komodoCall('read', 'GetVersion', {}, conn, 6000);
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Komodo refused that API key and secret', 400);
    if (/answered 404|isn't JSON/.test(err.message)) throw new UpstreamError('That doesn\'t look like Komodo Core (it\'s usually port 9120)', 400);
    throw err;
  }
  if (!v || !v.version) throw new UpstreamError('That doesn\'t look like Komodo', 400);
  const sum = await komodoCall('read', 'GetStacksSummary', {}, conn, 6000).catch(() => null);
  return { version: String(v.version), ...(sum ? { note: `${num(sum.total)} ${num(sum.total) === 1 ? 'stack' : 'stacks'}` } : {}) };
}

const KOMODO_STATE = { running: 'running', deploying: 'busy', restarting: 'busy', removing: 'busy', paused: 'stopped', stopped: 'stopped', created: 'stopped', dead: 'stopped', down: 'stopped', unhealthy: 'unhealthy', unknown: 'unknown' };

async function komodo() {
  const [list, servers] = await Promise.all([komodoCall('read', 'ListStacks', {}), komodoCall('read', 'ListServers', {}).catch(() => [])]);
  return {
    stacks: (Array.isArray(list) ? list : []).filter((x) => x && NAME.test(String(x.name || ''))).map((x) => {
      const st = String((x.info && x.info.state) || 'unknown').toLowerCase();
      return { id: String(x.id || x.name), name: String(x.name), server: String((x.info && x.info.server_name) || ''), state: KOMODO_STATE[st] || 'unknown', raw: st };
    }),
    servers: (Array.isArray(servers) ? servers : []).map((x) => ({ name: String(x.name || ''), state: String((x.info && x.info.state) || '') })),
  };
}

/* ---------- Together ---------- */

export const overview = remember(10000, async () => {
  const errors = [];
  const sources = [];
  await Promise.all(IDS.filter((id) => svc(id)).map(async (id) => {
    try {
      if (id === 'dockge') sources.push({ id, name: byId(id).name, links: links(id), stacks: await dockge(), servers: [] });
      else sources.push({ id, name: byId(id).name, links: links(id), ...(await komodo()) });
    } catch (err) { errors.push(`${byId(id).name}: ${err.message}`); }
  }));
  if (!sources.length && errors.length) throw new UpstreamError(errors.join(' · '), 502);
  const order = { unhealthy: 0, busy: 1, running: 2, stopped: 3, draft: 4, unknown: 5 };
  for (const s of sources) s.stacks.sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name));
  sources.sort((a, b) => IDS.indexOf(a.id) - IDS.indexOf(b.id));
  const all = sources.flatMap((s) => s.stacks);
  return { sources, errors, running: all.filter((x) => x.state === 'running').length, total: all.length };
});

const DOCKGE_EVENT = { start: 'startStack', stop: 'stopStack', restart: 'restartStack' };
const KOMODO_EXEC = { start: 'StartStack', stop: 'StopStack', restart: 'RestartStack' };
const SAID = { start: 'Starting', stop: 'Stopping', restart: 'Restarting' };

/** Start, stop or restart a stack SignalBox has listed (never a name it hasn't seen). */
export async function act(source, id, action) {
  if (!IDS.includes(source) || !svc(source) || !DOCKGE_EVENT[action]) throw new UpstreamError('Unknown stack or action', 400);
  const o = await overview();
  const src = o.sources.find((x) => x.id === source);
  const stack = src && src.stacks.find((x) => x.id === id);
  if (!stack) throw new UpstreamError('That stack isn\'t listed', 404);
  if (source === 'dockge') {
    const sess = await dockgeSession(need('dockge'));
    try {
      await sess.stacks(); // its stack list also tells which way this Dockge wants actions sent
      const r = await sess.act(DOCKGE_EVENT[action], stack.name);
      if (!r || !r.ok) throw new UpstreamError(`Dockge couldn't do that${r && r.msg ? `: ${String(r.msg).slice(0, 120)}` : ''}`, 502);
    } finally { sess.close(); }
  } else {
    await komodoCall('execute', KOMODO_EXEC[action], { stack: stack.id });
  }
  clearCaches();
  return { ok: true, message: `${SAID[action]} ${stack.name}` };
}
