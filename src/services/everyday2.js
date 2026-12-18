// Everyday extras: Karakeep and Linkwarden (recent saves), n8n (failed workflow runs), Gitea and Forgejo
// (repos, open issues and pull requests), Tandoor (meal plan, joins the Meals card), Gotify (SignalBox's
// alerts) and a Minecraft server (players online, over the game's own status ping).

import net from 'node:net';
import { links, need, svc } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, base, bearer, tested, ago, str, safeUrl } from './kit.js';

const { remember, clear } = cacheSet();
export const clearCaches = clear;

/* ---------- Karakeep: an API key (Settings → API Keys) ---------- */

function kk(path, conn) {
  const s = conn || need('karakeep');
  return request(`${base(s)}/api/v1${path}`, { service: 'Karakeep', timeout: 8000, headers: bearer(s.key) });
}
export function testKarakeep(conn) {
  return tested(async () => {
    const r = await kk('/bookmarks?limit=1', conn);
    if (!r || !Array.isArray(r.bookmarks)) throw new UpstreamError('That doesn\'t look like Karakeep', 400);
    return { version: '' };
  }, { name: 'Karakeep', refused: 'Karakeep refused that API key' });
}
export const karakeepCard = remember(5 * 60000, async () => {
  const r = await kk('/bookmarks?limit=8&sortOrder=desc');
  const list = (r && r.bookmarks) || [];
  return {
    sections: [{
      title: 'Latest saves',
      rows: list.map((b) => { const c = b.content || {}; return { title: str(b.title || c.title || c.url || c.fileName || 'Saved item', 160), sub: c.url ? str(new URL(safeUrl(c.url) || 'http://x').hostname.replace(/^www\./, ''), 60) : str(c.type, 20), right: ago(Date.parse(b.createdAt)), url: safeUrl(c.url) }; }),
      empty: 'Nothing saved yet.',
    }],
    links: links('karakeep'),
  };
});

/* ---------- Linkwarden: an access token (Settings → Access Tokens) ---------- */

function lw(path, conn) {
  const s = conn || need('linkwarden');
  return request(`${base(s)}/api/v1${path}`, { service: 'Linkwarden', timeout: 8000, headers: bearer(s.key) });
}
export function testLinkwarden(conn) {
  return tested(async () => {
    const r = await lw('/links?sort=0', conn);
    if (!r || !Array.isArray(r.response)) throw new UpstreamError('That doesn\'t look like Linkwarden', 400);
    return { version: '' };
  }, { name: 'Linkwarden', refused: 'Linkwarden refused that access token' });
}
export const linkwardenCard = remember(5 * 60000, async () => {
  const r = await lw('/links?sort=0');
  const list = ((r && r.response) || []).slice(0, 8);
  return {
    sections: [{ title: 'Latest saves', rows: list.map((l) => ({ title: str(l.name || l.url || 'Link', 160), sub: str(l.collection && l.collection.name, 60), right: ago(Date.parse(l.createdAt)), url: safeUrl(l.url) })), empty: 'Nothing saved yet.' }],
    links: links('linkwarden'),
  };
});

/* ---------- n8n: the public API (Settings → n8n API → Create an API key) ---------- */

function n8(path, conn) {
  const s = conn || need('n8n');
  return request(`${base(s)}/api/v1${path}`, { service: 'n8n', timeout: 8000, headers: { 'X-N8N-API-KEY': s.key || '' } });
}
export function testN8n(conn) {
  return tested(async () => {
    const r = await n8('/workflows?limit=1', conn);
    if (!r || !Array.isArray(r.data)) throw new UpstreamError('That doesn\'t look like n8n', 400);
    return { version: '' };
  }, { name: 'n8n', refused: 'n8n refused that API key' });
}
export const n8nCard = remember(60000, async () => {
  const [wf, failed] = await Promise.all([n8('/workflows?limit=250'), n8('/executions?status=error&limit=20').catch(() => null)]);
  const flows = (wf && wf.data) || [];
  const name = new Map(flows.map((w) => [String(w.id), w.name]));
  const fails = ((failed && failed.data) || []).filter((e) => Date.now() - (Date.parse(e.stoppedAt || e.startedAt) || 0) < 7 * 86400000);
  return {
    sum: fails.length ? `${fails.length} failed this week` : 'No failures this week',
    stats: [{ label: 'Workflows', value: String(flows.length) }, { label: 'Active', value: String(flows.filter((w) => w.active).length), tone: 'ok' }, { label: 'Failed (7 days)', value: String(fails.length), tone: fails.length ? 'bad' : 'ok' }],
    sections: [{ title: 'Failed runs', rows: fails.slice(0, 8).map((e) => ({ title: str(name.get(String(e.workflowId)) || `Workflow ${e.workflowId}`, 120), sub: str(e.mode, 20), right: ago(Date.parse(e.stoppedAt || e.startedAt)), tone: 'bad' })), empty: 'No failed runs in the last week.' }],
    links: links('n8n'),
  };
});

/* ---------- Gitea and Forgejo: the same API, an access token with read access ---------- */

function gt(id, path, conn) {
  const s = conn || need(id);
  const name = id === 'forgejo' ? 'Forgejo' : 'Gitea';
  return request(`${base(s)}/api/v1${path}`, { service: name, timeout: 8000, headers: { Authorization: `token ${s.key || ''}` } });
}
export function testForge(id) {
  const name = id === 'forgejo' ? 'Forgejo' : 'Gitea';
  return (conn) => tested(async () => {
    const v = await gt(id, '/version', conn);
    if (!v || !v.version) throw new UpstreamError(`That doesn't look like ${name}`, 400);
    await gt(id, '/user', conn); // needs the token
    return { version: str(v.version, 30) };
  }, { name, refused: `${name} refused that token (give it read access to repositories, issues and your user)` });
}
const forgeCard = (id) => remember(5 * 60000, async () => {
  const [repos, issues, pulls] = await Promise.all([
    gt(id, '/repos/search?limit=50&sort=updated&order=desc'),
    gt(id, '/repos/issues/search?state=open&type=issues&limit=50').catch(() => []),
    gt(id, '/repos/issues/search?state=open&type=pulls&limit=50').catch(() => []),
  ]);
  const list = (repos && repos.data) || [];
  const row = (x) => ({ title: str(x.title, 160), sub: str(x.repository && (x.repository.full_name || x.repository.name), 80), right: ago(Date.parse(x.updated_at)), url: safeUrl(x.html_url) });
  const iss = Array.isArray(issues) ? issues : [];
  const prs = Array.isArray(pulls) ? pulls : [];
  return {
    sum: `${list.length} repos`,
    stats: [{ label: 'Repos', value: String(list.length) }, { label: 'Open issues', value: String(iss.length), tone: iss.length ? 'warn' : undefined }, { label: 'Open pull requests', value: String(prs.length) }],
    sections: [
      { title: 'Pull requests', rows: prs.slice(0, 5).map(row), empty: 'No open pull requests.' },
      { title: 'Issues', rows: iss.slice(0, 5).map(row), empty: 'No open issues.' },
    ],
    links: links(id),
  };
});
export const giteaCard = forgeCard('gitea');
export const forgejoCard = forgeCard('forgejo');

/* ---------- Tandoor Recipes: an API token (Settings → API → generate), for the Meals card ---------- */

function td(path, conn) {
  const s = conn || need('tandoor');
  return request(`${base(s)}/api${path}`, { service: 'Tandoor', timeout: 8000, headers: bearer(s.key) });
}
export function testTandoor(conn) {
  return tested(async () => {
    const r = await td('/recipe/?page_size=1', conn);
    if (!r || r.count == null) throw new UpstreamError('That doesn\'t look like Tandoor', 400);
    return { version: '', recipes: num(r.count) };
  }, { name: 'Tandoor', refused: 'Tandoor refused that token' });
}
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TYPE = (t) => { const x = String(t || '').toLowerCase(); return ['breakfast', 'lunch', 'dinner', 'snack', 'dessert', 'side', 'drink'].find((k) => x.includes(k)) || 'dinner'; };
/** Same shape as Mealie's part of the Meals card. */
export const tandoorMeals = remember(5 * 60000, async () => {
  const today = new Date();
  const end = new Date(today.getTime() + 6 * 86400000);
  const [plan, recent] = await Promise.all([td(`/meal-plan/?from_date=${ymd(today)}&to_date=${ymd(end)}`), td('/recipe/?page_size=8&sort_order=-created_at').catch(() => null)]);
  const items = Array.isArray(plan) ? plan : (plan && plan.results) || [];
  const s = svc('tandoor');
  const recipe = (r) => (r && r.id ? { id: String(r.id), name: str(r.name || 'Recipe', 120), path: `/recipe/${num(r.id)}/`, image: null, time: r.working_time ? `${num(r.working_time) + num(r.waiting_time)} min` : '' } : null);
  return {
    recipes: recent ? num(recent.count) : null,
    meals: items.map((m) => ({ date: String(m.from_date || '').slice(0, 10), type: TYPE(m.meal_type && m.meal_type.name), title: str((m.recipe && m.recipe.name) || m.title, 120), recipe: recipe(m.recipe) })).filter((m) => m.title && m.date),
    recent: ((recent && recent.results) || []).map(recipe).filter(Boolean).slice(0, 8),
    links: s ? links('tandoor') : null,
  };
});

/* ---------- Gotify: an application token; SignalBox sends its alerts there ---------- */

export async function testGotify(conn) {
  const s = conn || need('gotify');
  return tested(async () => {
    const v = await request(`${base(s)}/version`, { service: 'Gotify', timeout: 6000 });
    if (!v || !v.version) throw new UpstreamError('That doesn\'t look like Gotify', 400);
    // /version doesn't need the token, so a test of what was typed sends one message to prove it works
    // (never the dashboard's health checks of the saved one)
    if (!s.savedAt) {
      await request(`${base(s)}/message`, { method: 'POST', service: 'Gotify', timeout: 8000, headers: { 'X-Gotify-Key': s.key || '' }, body: { title: 'SignalBox is connected', message: 'Alerts from SignalBox will show up here.', priority: 3 } });
    }
    return { version: str(v.version, 20), ...(s.savedAt ? {} : { note: 'Sent a test message' }) };
  }, { name: 'Gotify', refused: 'Gotify refused that application token (make one under Apps, not Clients)' });
}
export async function gotifySend({ title, message, priority = 5, click }) {
  const s = need('gotify');
  return request(`${base(s)}/message`, {
    method: 'POST', service: 'Gotify', timeout: 8000, headers: { 'X-Gotify-Key': s.key || '' },
    body: { title: str(title, 200), message: str(message, 2000), priority: Math.max(0, Math.min(10, num(priority, 5))), ...(click ? { extras: { 'client::notification': { click: { url: click } } } } : {}) },
  });
}

/* ---------- Minecraft (Java Edition): the server list ping on the game port, no account needed ---------- */

const varint = (n) => { const out = []; let v = n >>> 0; do { let b = v & 0x7f; v >>>= 7; if (v) b |= 0x80; out.push(b); } while (v); return Buffer.from(out); };
function readVarint(buf, at) { let n = 0; let shift = 0; let i = at; for (;;) { if (i >= buf.length) return null; const b = buf[i++]; n |= (b & 0x7f) << shift; if (!(b & 0x80)) return [n, i]; shift += 7; if (shift > 35) throw new Error('bad varint'); } }
const packet = (...parts) => { const body = Buffer.concat(parts); return Buffer.concat([varint(body.length), body]); };

/** The JSON a Minecraft server answers to the status ping. */
export function mcPing(host, port, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    const done = (err, v) => { sock.destroy(); clearTimeout(t); if (err) reject(err); else resolve(v); };
    const t = setTimeout(() => done(new UpstreamError('The Minecraft server timed out', 504)), timeout);
    sock.on('error', () => done(new UpstreamError('The Minecraft server is unreachable', 504)));
    sock.on('connect', () => {
      const h = Buffer.from(host, 'utf8');
      const p = Buffer.alloc(2); p.writeUInt16BE(port);
      sock.write(Buffer.concat([packet(varint(0), varint(767), varint(h.length), h, p, varint(1)), packet(varint(0))]));
    });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length > 1 << 20) return done(new UpstreamError('The Minecraft server sent too much', 502));
      try {
        const len = readVarint(buf, 0); if (!len) return;
        if (buf.length < len[1] + len[0]) return;
        const id = readVarint(buf, len[1]); const sl = readVarint(buf, id[1]);
        if (id[0] !== 0) return done(new UpstreamError('That doesn\'t look like a Minecraft server', 400));
        done(null, JSON.parse(buf.subarray(sl[1], sl[1] + sl[0]).toString('utf8')));
      } catch { done(new UpstreamError('That doesn\'t look like a Minecraft server', 400)); }
    });
  });
}
const mcAddr = (s) => { const u = new URL(s.url); return { host: u.hostname, port: num(u.port) || 25565 }; };
const motd = (d) => (typeof d === 'string' ? d : d ? [d.text || '', ...(d.extra || []).map((x) => (typeof x === 'string' ? x : x.text || ''))].join('') : '').replace(/§./g, '').trim();
export async function testMinecraft(conn) {
  const { host, port } = mcAddr(conn || need('minecraft'));
  const r = await mcPing(host, port);
  if (!r || !r.version) throw new UpstreamError('That doesn\'t look like a Minecraft server', 400);
  return { version: str(r.version.name, 30) };
}
export const minecraftCard = remember(30000, async () => {
  const { host, port } = mcAddr(need('minecraft'));
  const r = await mcPing(host, port);
  const p = r.players || {};
  const names = (p.sample || []).map((x) => str(x.name, 30)).filter((n) => /^\w{1,16}$/.test(n));
  return {
    sum: `${num(p.online)} / ${num(p.max)} online`,
    stats: [{ label: 'Online', value: `${num(p.online)} / ${num(p.max)}`, tone: num(p.online) ? 'ok' : undefined }, { label: 'Version', value: str(r.version && r.version.name, 30) }],
    sections: [{ title: str(motd(r.description), 120) || 'Players', rows: names.map((n) => ({ title: n })), empty: num(p.online) ? 'The server doesn\'t share player names.' : 'Nobody is playing right now.' }],
    links: null,
  };
});
