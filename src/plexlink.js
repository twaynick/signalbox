// "Connect Plex" on a person's Account page: they sign in on Plex's own page, and SignalBox gets a key that
// opens this one Plex server as them, so their own watch progress can be read and written there.
// SignalBox never sees their password, and it doesn't keep the key to their Plex account: that one is used
// once, to find this server's key, and then dropped.
// Plex's documented PIN sign-in (developer.plex.tv, checked 2026-12).

import { randomUUID } from 'node:crypto';
import * as store from './store.js';
import { plexCall } from './services/media.js';
import { svc } from './services/catalog.js';
import { request, UpstreamError } from './util.js';

// Tests point this at a pretend server; nobody else needs to change it.
const PLEX = () => (process.env.SB_PLEX_TV || 'https://plex.tv').replace(/\/+$/, '');
const WAIT = 15 * 60000;
const waiting = new Map(); // person's id → { pin, code, at }

/** Plex wants every app to have a name and an id of its own, the same one each time. */
function headers(token) {
  const db = store.get();
  if (!db.plexClientId) { db.plexClientId = randomUUID(); store.save(); }
  return { 'X-Plex-Product': 'SignalBox', 'X-Plex-Client-Identifier': db.plexClientId, ...(token ? { 'X-Plex-Token': token } : {}) };
}
const call = (path, { token, ...opts } = {}) => request(`${PLEX()}${path}`, { timeout: 10000, ...opts, service: 'Plex', headers: headers(token) });
const userOf = (id) => store.get().users.find((x) => x.id === id);

export function status(u) {
  const me = userOf(u.id);
  return { available: !!svc('plex'), connected: !!(me && me.plexAuth), name: (me && me.plexAuth && me.plexAuth.name) || '' };
}

/** Starts a sign-in: the page to open, on plex.tv. */
export async function begin(u) {
  if (!svc('plex')) throw new UpstreamError('Plex isn\'t connected to SignalBox yet. An admin can add it in Settings → Services.', 400);
  const r = await call('/api/v2/pins?strong=true', { method: 'POST' });
  if (!r || !r.id || !r.code) throw new UpstreamError('Plex didn\'t start the sign-in. Try again in a moment.');
  waiting.set(u.id, { pin: String(r.id), at: Date.now() });
  const q = new URLSearchParams({ clientID: headers()['X-Plex-Client-Identifier'], code: r.code, 'context[device][product]': 'SignalBox' });
  return { url: `https://app.plex.tv/auth#?${q}` };
}

/** An admin connecting an account for someone else. */
export function person(id) {
  const u = userOf(id);
  if (!u) throw new UpstreamError('No one with that id', 404);
  return u;
}

/** Has the person finished signing in? The page asks every couple of seconds.
 *  `by`: the admin doing it for them. Plex's page signs in whoever that browser knows, which is easily the admin. */
export async function check(u, by = null) {
  const w = waiting.get(u.id);
  if (!w) return { ...status(u), waiting: false };
  if (Date.now() - w.at > WAIT) { waiting.delete(u.id); throw new UpstreamError('That sign-in took too long. Press Connect Plex to start again.', 400); }
  if (!/^\d+$/.test(w.pin)) { waiting.delete(u.id); throw new UpstreamError('Plex didn\'t start the sign-in. Try again in a moment.'); }
  const r = await call(`/api/v2/pins/${w.pin}`).catch((err) => {
    if (err.status === 404) { waiting.delete(u.id); throw new UpstreamError('That sign-in ran out. Press Connect Plex to start again.', 400); }
    throw err;
  });
  const token = r && r.authToken;
  if (!token) return { ...status(u), waiting: true };
  if (waiting.get(u.id) !== w) return { ...status(u), waiting: false }; // another check got here first
  waiting.delete(u.id);
  const [who, list, root] = await Promise.all([call('/api/v2/user', { token }), call('/api/v2/resources?includeHttps=1', { token }), plexCall('/')]);
  const machine = root && root.MediaContainer && root.MediaContainer.machineIdentifier;
  const here = (Array.isArray(list) ? list : []).find((x) => machine && x.clientIdentifier === machine && x.accessToken);
  const name = String((who && (who.username || who.title || who.friendlyName)) || 'Plex account').slice(0, 80);
  if (!here) throw new UpstreamError(`${name} can't open this Plex server. Whoever runs it has to share it with that account in Plex first.`, 400);
  const id = String((who && (who.uuid || who.id)) || name);
  if (by && by.id !== u.id) {
    const other = store.get().users.find((x) => x.id !== u.id && x.plexAuth && x.plexAuth.id === id);
    if (here.owned || other) throw new UpstreamError(`Plex signed in as ${name}, ${other ? `which is already ${other.displayName}'s account here` : 'the account that owns the server'}. Nothing was changed. Open the link in a private window and sign in as the right person.`, 400);
  }
  const me = userOf(u.id);
  if (!me) throw new UpstreamError('No one with that id', 404);
  me.plexAuth = { id, name, key: here.accessToken, at: Date.now(), ...(Number(who && who.id) > 0 ? { num: Number(who.id) } : {}), ...(here.owned ? { owner: true } : {}) };
  // They chose their own account, so that wins over the saved token's. "Off" is the admin's call and stays.
  if (me.links && me.links.watchPlex === 'owner') me.links.watchPlex = 'auto';
  store.saveNow();
  return { ...status(u), waiting: false, linked: true };
}

export function cancel(u) { waiting.delete(u.id); return status(u); }

export function disconnect(u) {
  waiting.delete(u.id);
  const me = userOf(u.id);
  if (me) { delete me.plexAuth; store.saveNow(); }
  return status(u);
}
