// Small helpers shared by every service module. No dependencies: Node 22's fetch is enough.

import { timingSafeEqual } from 'node:crypto';
import { pipeline } from 'node:stream';

export class UpstreamError extends Error {
  /** `message` is shown to you on the dashboard, so keep URLs and keys out of it. */
  constructor(message, status = 502, detail = '') {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

// Keys and tokens never reach the logs, even inside an upstream URL.
const SECRET_PARAMS = /([?&](apikey|api_key|X-Plex-Token|token|t|s|p)=)[^&]+/gi;
export const redact = (s) => String(s).replace(SECRET_PARAMS, '$1***');

export async function request(url, { method = 'GET', headers = {}, body, timeout = 10000, service = 'Service', raw = false, text: plain = false } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
      redirect: 'manual',
    });
  } catch (err) {
    const why = err.name === 'TimeoutError' ? 'timed out' : 'is unreachable';
    throw new UpstreamError(`${service} ${why}`, 504, redact(`${method} ${url}: ${err.message}`));
  }
  if (raw) return res;
  const text = await res.text();
  if (!res.ok) {
    const status = res.status === 401 || res.status === 403 ? 502 : res.status >= 500 ? 502 : res.status;
    const hint = res.status === 401 || res.status === 403 ? ' (check its API key)' : '';
    throw new UpstreamError(`${service} answered ${res.status}${hint}`, status, redact(`${method} ${url}: ${text.slice(0, 300)}`));
  }
  if (!text || plain) return text || null;
  try {
    return JSON.parse(text);
  } catch {
    throw new UpstreamError(`${service} sent something that isn't JSON`, 502, redact(`${method} ${url}: ${text.slice(0, 120)}`));
  }
}

const CACHED_MAX = 1000;

/** Remembers a result for `ttl` ms and shares one in-flight request between callers. */
export function cached(ttl, fn) {
  const store = new Map();
  const get = async (...args) => {
    const key = JSON.stringify(args);
    const hit = store.get(key);
    const now = Date.now();
    if (hit && (hit.pending || now - hit.at < ttl)) return hit.value;
    const value = fn(...args);
    store.set(key, { at: now, value, pending: true });
    if (store.size > 100) sweep(now);
    try {
      await value;
      store.set(key, { at: Date.now(), value, pending: false });
    } catch {
      store.delete(key);
    }
    return value;
  };
  // Results asked for with many different arguments (one per title, say) would otherwise pile up for good:
  // past 100, the expired ones go, and past MAX the oldest go too
  const sweep = (now) => {
    for (const [k, v] of store) if (!v.pending && now - v.at >= ttl) store.delete(k);
    for (const [k, v] of store) { if (store.size <= CACHED_MAX) break; if (!v.pending) store.delete(k); }
  };
  get.clear = () => store.clear();
  get.size = () => store.size;
  return get;
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export const trimUrl = (u) => (u || '').replace(/\/+$/, '');
export const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
export const isInt = (v) => /^\d{1,10}$/.test(String(v));

/** Streams into a response. A source that fails halfway (a service dropping the connection,
 *  a file removed while it's read) just ends that response, instead of taking the server down. */
export function pump(src, res) {
  pipeline(src, res, () => { /* the viewer left or the source broke: nothing more to send */ });
}

/** A fetch whose time limit is only for the answer to start. AbortSignal.timeout would also cut off
 *  the body, which for a book or a song can take as long as listening to it. */
export async function openStream(url, { headers = {}, timeout = 30000 } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  try { return await fetch(url, { headers, redirect: 'manual', signal: ac.signal }); } finally { clearTimeout(t); }
}
