// FreshRSS: unread count and the newest unread articles, through its Google Reader API.
// Needs the API turned on (Administration → Authentication → Allow API access) and the user's
// API password (Profile → API management), which is separate from the normal password.

import { links, need } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); tokens.clear(); };
const tokens = new Map(); // url|user → token
const pending = new Map();

// Titles come HTML-escaped
const unhtml = (t) => String(t || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const api = (s) => `${String(s.url).replace(/\/(api\/greader\.php|p\/api\/greader\.php)\/?$/, '').replace(/\/+$/, '')}/api/greader.php`;

async function fetchText(url, opts, timeout) {
  try {
    return await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`FreshRSS ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
}

async function signIn(s, timeout) {
  const res = await fetchText(`${api(s)}/accounts/ClientLogin`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ Email: s.username || '', Passwd: s.password || '' }).toString() }, timeout);
  const text = await res.text();
  if (res.status === 401 || res.status === 403) throw new UpstreamError('FreshRSS refused that username and API password (use the API password from Profile → API management, not your normal one)', 400);
  if (res.status === 404 || /<html/i.test(text)) throw new UpstreamError('That doesn\'t look like FreshRSS, or its API is turned off (Administration → Authentication → Allow API access)', 400);
  const token = (/^Auth=(.+)$/m.exec(text) || [])[1];
  if (!res.ok || !token) throw new UpstreamError(`FreshRSS answered ${res.status}`, 502);
  return token.trim();
}

async function call(path, { conn, timeout = 8000 } = {}) {
  const s = conn || need('freshrss');
  const who = `${s.url}|${s.username}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    let token = conn ? null : tokens.get(who);
    if (!token && conn) token = await signIn(s, timeout);
    else if (!token) {
      // Calls made at the same time share one sign-in
      if (!pending.has(who)) pending.set(who, signIn(s, timeout).then((t) => { tokens.set(who, t); return t; }).finally(() => pending.delete(who)));
      token = await pending.get(who);
    }
    const res = await fetchText(`${api(s)}/reader/api/0${path}`, { headers: { Authorization: `GoogleLogin auth=${token}`, Accept: 'application/json' } }, timeout);
    if (res.status === 401 && !conn && attempt === 0) { tokens.delete(who); continue; }
    if (!res.ok) throw new UpstreamError(`FreshRSS answered ${res.status}`, 502);
    try { return JSON.parse(await res.text()); } catch { throw new UpstreamError('FreshRSS sent something that isn\'t JSON', 502); }
  }
  throw new UpstreamError('FreshRSS refused the sign-in', 502);
}

export async function test(conn) {
  const u = await call('/unread-count?output=json', { conn, timeout: 6000 });
  if (!u || !Array.isArray(u.unreadcounts)) throw new UpstreamError('That doesn\'t look like FreshRSS', 400);
  return { version: '', note: `${unreadTotal(u).toLocaleString('en-US')} unread` };
}

function unreadTotal(u) {
  const all = (u.unreadcounts || []).find((x) => /\/state\/com\.google\/reading-list$/.test(String(x.id)));
  return all ? num(all.count) : (u.unreadcounts || []).filter((x) => String(x.id).startsWith('feed/')).reduce((a, x) => a + num(x.count), 0);
}

export const overview = remember(2 * 60000, async () => {
  const [u, items] = await Promise.all([
    call('/unread-count?output=json'),
    call('/stream/contents/user/-/state/com.google/reading-list?xt=user/-/state/com.google/read&n=12&output=json').catch(() => null),
  ]);
  const feeds = (u.unreadcounts || []).filter((x) => String(x.id).startsWith('feed/'));
  return {
    unread: unreadTotal(u),
    feedsWithUnread: feeds.filter((x) => num(x.count) > 0).length,
    items: ((items && items.items) || []).map((x) => ({
      title: unhtml(x.title || 'Untitled').slice(0, 300),
      feed: unhtml((x.origin && x.origin.title) || '').slice(0, 100),
      url: ((x.canonical || x.alternate || [])[0] || {}).href || '',
      at: num(x.published) * 1000 || num(x.crawlTimeMsec) || null,
    })).map((x) => ({ ...x, url: /^https?:\/\//.test(x.url) ? x.url : '' })),
    links: links('freshrss'),
  };
});
