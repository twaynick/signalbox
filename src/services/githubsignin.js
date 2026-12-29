// "Sign in with GitHub": GitHub's device flow. SignalBox asks GitHub for a short code, someone types it in on
// github.com, and GitHub then hands the token to this server. Nothing goes through signalbox.site.
//
// The client ID only says which app is asking. It isn't a secret (this flow uses none), so it can be in the code.
// It's an OAuth app and not a GitHub App on purpose: whoever holds a GitHub App's private key can reach every
// repo it's installed on, and nobody but you should be able to do that.

import { randomBytes } from 'node:crypto';
import { host } from '../repos.js';
import * as store from '../store.js';
import { UpstreamError } from '../util.js';
import { byId } from './catalog.js';

const CLIENT_ID = 'Ov23liXRI4vARQsbDzyu'; // SignalBox's own, registered once at github.com/settings/applications
const SCOPES = 'repo workflow';
export const clientId = () => process.env.SB_GITHUB_CLIENT_ID || CLIENT_ID;

const pending = new Map(); // id -> { user, device, next, wait, until }

async function ask(path, form) {
  let res;
  try {
    res = await fetch(`${host()}${path}`, { method: 'POST', headers: { Accept: 'application/json', 'User-Agent': 'SignalBox' }, body: new URLSearchParams(form), redirect: 'manual', signal: AbortSignal.timeout(12000) });
  } catch { throw new UpstreamError('GitHub is unreachable', 504); }
  const d = await res.json().catch(() => null);
  if (!d || typeof d !== 'object') throw new UpstreamError(`GitHub answered ${res.status}`, 502);
  return d;
}

/** Asks for a code to show. The other half of it, which gets the token, stays on the server. */
export async function start(user) {
  if (!clientId()) throw new UpstreamError('This SignalBox can\'t sign in to GitHub yet. Use a token instead.', 409);
  const now = Date.now();
  for (const [k, p] of pending) if (p.until < now || p.user === user.id) pending.delete(k);
  const d = await ask('/login/device/code', { client_id: clientId(), scope: SCOPES });
  if (!d.device_code || !/^[A-Z0-9-]{4,20}$/i.test(String(d.user_code))) throw new UpstreamError(d.error === 'device_flow_disabled' ? 'Signing in with a code is turned off for this app on GitHub' : 'GitHub didn\'t give a code. Try again in a minute.', 502);
  const id = randomBytes(12).toString('hex');
  const wait = Math.max(1, Number(d.interval) || 5) * 1000;
  const until = now + Math.min(3600, Number(d.expires_in) || 900) * 1000;
  pending.set(id, { user: user.id, device: String(d.device_code), next: now + wait, wait, until });
  return { id, code: String(d.user_code), url: `${host()}/login/device`, wait, until };
}

/** Has the code been typed in? Answers { waiting } until then. save(conn) keeps the token, once GitHub has given it. */
export async function check(id, user, save) {
  const p = pending.get(String(id));
  if (!p || p.user !== user.id) throw new UpstreamError('That code isn\'t good any more. Get a new one.', 410);
  if (Date.now() > p.until) { pending.delete(id); throw new UpstreamError('That code ran out. Get a new one.', 410); }
  if (Date.now() < p.next) return { waiting: true };
  p.next = Date.now() + p.wait;
  let d;
  try { d = await ask('/login/oauth/access_token', { client_id: clientId(), device_code: p.device, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }); } catch { return { waiting: true }; } // a hiccup: the next check tries again
  if (d.error === 'authorization_pending') return { waiting: true };
  if (d.error === 'slow_down') { p.wait = Math.max(p.wait + 5000, (Number(d.interval) || 0) * 1000); p.next = Date.now() + p.wait; return { waiting: true }; }
  pending.delete(id);
  if (d.error === 'access_denied') throw new UpstreamError('You cancelled it on GitHub', 409);
  if (d.error === 'expired_token' || d.error === 'token_expired') throw new UpstreamError('That code ran out. Get a new one.', 410);
  if (d.error || !d.access_token) throw new UpstreamError('GitHub didn\'t let SignalBox in. Get a new code, or use a token.', 502);
  if (d.expires_in) throw new UpstreamError('GitHub gave a sign-in that ends in a few hours. Turn off "Expire user access tokens" for this app on GitHub, or use a token.', 409);
  const was = store.get().services.github;
  const api = process.env.SB_GITHUB_API || byId('github').defaultUrl; // the tests use a pretend one
  return save({ url: api, publicUrl: (was && was.publicUrl) || '', key: String(d.access_token) });
}
