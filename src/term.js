// Terminals in the browser: the Proxmox node shell and LXC consoles, and the screens of VMs, relayed through SignalBox.
//
// 1. An admin's page asks POST /api/term/open for a terminal. SignalBox checks it exists and hands
//    back a ticket: random, single use, good for 30 seconds, and tied to that admin's session.
// 2. The page opens a WebSocket to /api/term/ws?ticket=…. SignalBox checks the ticket, the session
//    cookie (same session, still an admin) and the Origin (this site), then connects to Proxmox.
// 3. From then on SignalBox passes keystrokes one way and screen output the other.
//
// The browser never sees the Proxmox token, password or ticket. What it sends is checked:
//   "i<text>"   typed or pasted text (at most 64 KB at once)
//   "r<cols>x<rows>"  the terminal's size
// What it gets: binary messages are terminal output; text messages are JSON notes from SignalBox
// ({ t: 'status' | 'ready' | 'end', text }).
//
// A VM's screen goes the same way, but once it's ready everything both ways is VNC in binary messages, read by
// noVNC in the page (public/screen.js). Its 'ready' note has the VNC password Proxmox made for that one connection.

import { randomBytes } from 'node:crypto';
import * as ws from './ws.js';
import * as auth from './auth.js';
import * as proxmox from './services/proxmox.js';
import { UpstreamError } from './util.js';

const TICKET_MS = 30000;
const IDLE_MS = Number(process.env.SB_TERM_IDLE_MS) || 30 * 60000; // nothing typed for this long closes it
const MAX_MS = 12 * 3600000;
const MAX_PER_USER = 4;
const KEEPALIVE_MS = Number(process.env.SB_TERM_KEEPALIVE_MS) || 30000;
const MAX_INPUT = 64 * 1024;

const tickets = new Map(); // ticket -> { sessionHash, userId, who, target, at }
const open = new Map(); // userId -> how many terminals they have open

function prune() {
  const now = Date.now();
  for (const [k, t] of tickets) if (now - t.at > TICKET_MS) tickets.delete(k);
}

/** POST /api/term/open: a ticket for one terminal. */
export async function start(body, user) {
  if ((open.get(user.id) || 0) >= MAX_PER_USER) throw new UpstreamError(`You already have ${MAX_PER_USER} terminals open. Close one first.`, 429);
  const target = await proxmox.consoleTarget(body);
  await proxmox.consoleReady(body && body.tfa);
  prune();
  if (tickets.size > 100) throw new UpstreamError('Too many terminals starting at once', 429);
  const ticket = randomBytes(24).toString('base64url');
  tickets.set(ticket, { sessionHash: user.sessionHash, userId: user.id, who: user.username, target, at: Date.now() });
  return { ticket, title: target.title, screen: !!target.screen };
}

export const openCount = () => [...open.values()].reduce((a, b) => a + b, 0);

/** The HTTP upgrade for /api/term/ws. Everything is checked before the WebSocket is accepted. */
export function upgrade(req, socket, head, url) {
  prune();
  const key = url.searchParams.get('ticket') || '';
  const t = tickets.get(key);
  tickets.delete(key); // single use, whatever happens next
  const origin = String(req.headers.origin || '');
  let originHost = '';
  try { originHost = new URL(origin).host; } catch { /* missing or bad */ }
  if (!originHost || originHost !== req.headers.host) return ws.refuse(socket, 403, 'Forbidden');
  const user = auth.who(req);
  if (!user || user.role !== 'admin') return ws.refuse(socket, 403, 'Forbidden');
  if (!t || t.sessionHash !== user.sessionHash || t.userId !== user.id) return ws.refuse(socket, 403, 'Forbidden');
  if ((open.get(user.id) || 0) >= MAX_PER_USER) return ws.refuse(socket, 429, 'Too Many Requests');
  const browser = ws.accept(req, socket, head);
  if (!browser) return undefined;
  run(browser, t);
  return undefined;
}

async function run(browser, t) {
  const screen = !!t.target.screen;
  const it = screen ? 'screen' : 'terminal';
  const say = (o) => browser.send(JSON.stringify(o));
  open.set(t.userId, (open.get(t.userId) || 0) + 1);
  console.log(`[signalbox] ${it} opened by ${t.who}: ${t.target.title}`);
  let upstream = null;
  let ended = false;
  let idle = null;
  // Every so often: keep proxies from dropping a quiet connection, and close it if the person signed
  // out (or stopped being an admin) in the meantime
  const keepAlive = setInterval(() => {
    if (!auth.stillAdmin(t.sessionHash, t.userId)) return end('You were signed out, so it was closed.');
    browser.ping();
    if (upstream) { if (screen) upstream.conn.ping(); else upstream.conn.send('2'); }
    return undefined;
  }, KEEPALIVE_MS);
  const lifetime = setTimeout(() => end(`This ${it} was open for 12 hours, so SignalBox closed it.`), MAX_MS);
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => end(`Closed after 30 minutes without ${screen ? 'using it' : 'typing'}.`), IDLE_MS); };
  function end(text) {
    if (ended) return;
    ended = true;
    clearInterval(keepAlive);
    clearTimeout(lifetime);
    clearTimeout(idle);
    if (text) say({ t: 'end', text });
    browser.close(1000);
    if (upstream) upstream.conn.close(1000);
    const n = (open.get(t.userId) || 1) - 1;
    if (n > 0) open.set(t.userId, n); else open.delete(t.userId);
    console.log(`[signalbox] ${it} closed: ${t.target.title}`);
  }
  browser.on('close', () => end());
  browser.on('message', (data, isBinary) => {
    if (!upstream || ended) return;
    if (screen) {
      if (!isBinary) return;
      // Keys and the mouse count as using it (VNC messages 4, 5 and 255); the page asking for more picture doesn't
      if ([4, 5, 255].includes(data[0])) touch();
      upstream.conn.send(data);
      return;
    }
    if (isBinary) return;
    const m = String(data);
    if (m[0] === 'i') {
      const text = m.slice(1);
      if (!text || text.length > MAX_INPUT) return;
      touch();
      upstream.conn.send(`0:${Buffer.byteLength(text, 'utf8')}:${text}`);
    } else if (m[0] === 'r') {
      const r = /^r(\d{1,3})x(\d{1,3})$/.exec(m);
      if (!r) return;
      const cols = Math.max(2, Math.min(500, Number(r[1])));
      const rows = Math.max(2, Math.min(300, Number(r[2])));
      upstream.conn.send(`1:${cols}:${rows}:`);
    }
  });
  touch();
  say({ t: 'status', text: `Connecting to ${t.target.title}…` });
  try {
    upstream = await proxmox.openConsole(t.target);
  } catch (err) {
    if (!(err instanceof UpstreamError)) console.error(`[signalbox] terminal: ${err.message}`);
    return end(err instanceof UpstreamError ? err.message : `Couldn't open the ${it}`);
  }
  if (ended) { upstream.conn.close(1000); return undefined; }
  upstream.conn.on('close', () => end(screen ? 'The screen closed. The VM may have shut down.' : 'The terminal ended.'));
  say({ t: 'ready', text: t.target.title, ...(screen ? { password: upstream.password } : {}) });
  upstream.onData((b) => { if (!ended) browser.send(b); });
  return undefined;
}
