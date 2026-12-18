// Services SignalBox only checks for "does it answer" (and its version when it says): Authelia, Pocket ID,
// Actual Budget and Scrypted. They show as tiles in the Services card. None of them needs a key, and
// SignalBox never signs in to them (Scrypted would even create an account on a POST to /login, so it
// only reads GET /login).

import { need } from './catalog.js';
import { UpstreamError } from '../util.js';
import { base, str } from './kit.js';

async function probe(url, name) {
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`${name} ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* some answer with no body */ }
  return { status: res.status, json };
}

export async function testAuthelia(conn) {
  const r = await probe(`${base(conn || need('authelia'))}/api/health`, 'Authelia');
  if (r.status !== 200 || !r.json || String(r.json.status).toUpperCase() !== 'OK') throw new UpstreamError('That doesn\'t look like Authelia (or it isn\'t healthy)', 400);
  return { version: '' };
}

export async function testPocketid(conn) {
  const r = await probe(`${base(conn || need('pocketid'))}/healthz`, 'Pocket ID');
  if (r.status !== 204 && r.status !== 200) throw new UpstreamError(r.status === 503 ? 'Pocket ID is shutting down' : 'That doesn\'t look like Pocket ID', 400);
  return { version: '' };
}

export async function testActual(conn) {
  const s = conn || need('actual');
  const h = await probe(`${base(s)}/health`, 'Actual Budget');
  if (h.status !== 200 || !h.json || h.json.status !== 'UP') throw new UpstreamError('That doesn\'t look like Actual Budget\'s server', 400);
  const info = await probe(`${base(s)}/info`, 'Actual Budget').catch(() => null);
  return { version: str(info && info.json && info.json.build && info.json.build.version, 20) };
}

export async function testScrypted(conn) {
  const r = await probe(`${base(conn || need('scrypted'))}/login`, 'Scrypted');
  if (r.status !== 200 || !r.json || !('hasLogin' in r.json || 'username' in r.json || 'error' in r.json)) throw new UpstreamError('That doesn\'t look like Scrypted. Use its plain http port, like http://192.168.1.20:11080.', 400);
  return { version: '' };
}
