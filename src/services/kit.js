// Small shared pieces for the simpler services: caches, sign-in headers, form posts,
// friendlier test errors, and the one card shape the dashboard paints for them.
//
// A "lab card" is { sum, stats: [{ label, value, tone }], sections: [{ title, rows, empty }], actions, links }.
// A row is { title, sub, right, tone, url, act: { label, path, confirm } }. Tone is ok | warn | bad | muted.

import { cached, request, UpstreamError } from '../util.js';

export function cacheSet() {
  const caches = [];
  const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
  return { remember, clear: () => caches.forEach((c) => c.clear()) };
}

export const basic = (user, pass) => ({ Authorization: `Basic ${Buffer.from(`${user || ''}:${pass || ''}`).toString('base64')}` });
export const bearer = (key) => ({ Authorization: `Bearer ${key || ''}` });
export const base = (s) => String(s.url).replace(/\/+$/, '');

/** A form-encoded POST (some sign-ins only take forms). Returns parsed JSON, or the text if it isn't JSON. */
export async function postForm(url, fields, { service = 'Service', timeout = 8000, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(fields).toString(),
      signal: AbortSignal.timeout(timeout),
      redirect: 'manual',
    });
  } catch (err) {
    throw new UpstreamError(`${service} ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  const text = await res.text();
  if (!res.ok) throw new UpstreamError(`${service} answered ${res.status}`, res.status === 401 || res.status === 403 ? 502 : res.status >= 500 ? 502 : res.status);
  try { return JSON.parse(text); } catch { return text; }
}

/** Turn the usual failures of a connection test into plain sentences. */
export async function tested(fn, { name, refused, notIt }) {
  try {
    return await fn();
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError(refused || `${name} didn't accept that key`, 400);
    if (/answered 404|isn't JSON|answered 405/.test(err.message)) throw new UpstreamError(notIt || `That doesn't look like ${name}`, 400);
    throw err;
  }
}

export function get(url, { headers, service, timeout = 8000 } = {}) {
  return request(url, { headers, service, timeout });
}

/** Several services in one card: their stats side by side, their sections one after another. */
export function mergeCards(parts) {
  const ok = parts.filter((p) => p.card);
  const many = ok.length > 1;
  return {
    sum: ok.map((p) => p.card.sum).filter(Boolean).join(' · '),
    stats: ok.flatMap((p) => (p.card.stats || []).map((s) => ({ ...s, label: many ? `${p.name} · ${s.label}` : s.label }))),
    sections: ok.flatMap((p) => (p.card.sections || []).map((s) => ({ ...s, title: many && s.title ? `${p.name} · ${s.title}` : s.title || (many ? p.name : '') }))),
    actions: ok.flatMap((p) => p.card.actions || []),
    errors: parts.filter((p) => p.error).map((p) => `${p.name}: ${p.error}`),
    links: Object.fromEntries(ok.map((p) => [p.id, p.card.links || null])),
  };
}

export const ago = (ms) => {
  if (!ms) return '';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
export const bytes = (n) => {
  const v = Number(n) || 0;
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  let x = v;
  while (x >= 1000 && i < u.length - 1) { x /= 1000; i++; }
  return `${i ? x.toFixed(x < 10 ? 1 : 0) : x} ${u[i]}`;
};
export const str = (v, max = 200) => String(v == null ? '' : v).slice(0, max);
/** Only http(s) links go to the browser. */
export const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
