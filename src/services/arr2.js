// LazyLibrarian (wanted books, search for them) and autobrr (recent grabs, filters).

import { links, need } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, base, tested, ago, str } from './kit.js';

const { remember, clear } = cacheSet();
export const clearCaches = clear;

/* ---------- LazyLibrarian: its API only takes the key in the address (server to server, never shown) ---------- */

async function ll(cmd, extra = {}, conn) {
  const s = conn || need('lazylibrarian');
  const q = new URLSearchParams({ cmd, ...extra, apikey: s.key || '' });
  // Some commands answer plain text ("OK"), and a wrong key is a plain-text sentence too
  const res = await request(`${base(s)}/api?${q}`, { service: 'LazyLibrarian', timeout: 10000, raw: true });
  const text = await res.text();
  if (res.status === 401 || res.status === 403 || /api ?key|Missing api/i.test(text.slice(0, 200))) throw new UpstreamError('LazyLibrarian refused that API key', 400);
  if (!res.ok) throw new UpstreamError(`LazyLibrarian answered ${res.status}`, 502);
  try { return JSON.parse(text); } catch { return text.trim(); }
}

export function testLazylibrarian(conn) {
  return tested(async () => {
    const v = await ll('getVersion', {}, conn);
    if (!v || typeof v !== 'object' || !('current_version' in v)) throw new UpstreamError('That doesn\'t look like LazyLibrarian', 400);
    return { version: str(v.current_version, 12) };
  }, { name: 'LazyLibrarian', refused: 'LazyLibrarian refused that API key' });
}

export const lazylibrarianCard = remember(5 * 60000, async () => {
  const [wanted, snatched] = await Promise.all([ll('getWanted'), ll('getSnatched').catch(() => [])]);
  const w = Array.isArray(wanted) ? wanted : [];
  const sn = Array.isArray(snatched) ? snatched : [];
  return {
    sum: `${w.length} wanted`,
    stats: [{ label: 'Wanted', value: String(w.length), tone: w.length ? 'warn' : 'ok' }, { label: 'Snatched', value: String(sn.length) }],
    sections: [{ title: 'Wanted', rows: w.slice(0, 8).map((b) => ({ title: str(b.BookName || 'Book'), sub: str(b.AuthorName || '', 60), right: str(b.BookDate || '', 10) })), empty: 'Nothing wanted right now.' }],
    actions: w.length ? [{ label: 'Search for all wanted', what: 'search', confirm: `Search for all ${w.length} wanted book${w.length === 1 ? '' : 's'}?` }] : [],
    links: links('lazylibrarian'),
  };
});

export async function lazylibrarianAct(what) {
  if (what !== 'search') throw new UpstreamError('Unknown action', 400);
  await ll('forceBookSearch');
  lazylibrarianCard.clear();
  return { ok: true, message: 'LazyLibrarian is searching for your wanted books' };
}

/* ---------- autobrr: X-API-Token (Settings → API keys) ---------- */

function ab(path, conn) {
  const s = conn || need('autobrr');
  return request(`${base(s)}/api${path}`, { service: 'autobrr', timeout: 8000, headers: { 'X-API-Token': s.key || '' } });
}

export function testAutobrr(conn) {
  return tested(async () => {
    const c = await ab('/config', conn);
    if (!c || typeof c !== 'object' || !('version' in c)) throw new UpstreamError('That doesn\'t look like autobrr', 400);
    return { version: str(c.version, 20).replace(/^v/, '') };
  }, { name: 'autobrr', refused: 'autobrr refused that API key' });
}

const PUSH = { PUSH_APPROVED: ['Grabbed', 'ok'], PUSH_REJECTED: ['Rejected', 'muted'], PUSH_ERROR: ['Error', 'bad'], PENDING: ['Pending', 'warn'] };
export const autobrrCard = remember(60000, async () => {
  const [stats, rel, filters] = await Promise.all([ab('/release/stats').catch(() => null), ab('/release?limit=8&offset=0'), ab('/filters').catch(() => [])]);
  const list = (rel && rel.data) || [];
  const f = Array.isArray(filters) ? filters : [];
  return {
    sum: `${f.filter((x) => x.enabled).length} filters on`,
    stats: stats ? [
      { label: 'Seen', value: num(stats.total_count).toLocaleString('en-US') },
      { label: 'Grabbed', value: num(stats.push_approved_count).toLocaleString('en-US'), tone: 'ok' },
      { label: 'Rejected', value: num(stats.push_rejected_count).toLocaleString('en-US') },
      { label: 'Errors', value: num(stats.push_error_count).toLocaleString('en-US'), tone: num(stats.push_error_count) ? 'bad' : undefined },
    ] : [],
    sections: [{
      title: 'Latest releases',
      rows: list.map((r) => {
        const a = (r.action_status || [])[0];
        const [label, tone] = (a && PUSH[a.status]) || ['Matched', 'muted'];
        return { title: str(r.name || r.title), sub: [r.indexer && r.indexer.name, r.filter].filter(Boolean).map((v) => str(v, 40)).join(' · '), right: `${label} · ${ago(Date.parse(r.timestamp))}`, tone };
      }),
      empty: 'No releases yet.',
    }],
    links: links('autobrr'),
  };
});
