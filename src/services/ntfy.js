// ntfy: the latest notifications on the topics you pick, and whether the server is healthy.
// An access token (tk_…) is only needed if the server or the topics need a sign-in.

import { need } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

export const TOPIC = /^[-_A-Za-z0-9]{1,64}$/;
export const topicsOf = (s) => String(s.topics || '').split(/[\s,]+/).filter(Boolean).filter((t) => TOPIC.test(t)).slice(0, 20);

async function get(path, { conn, timeout = 8000, text = false } = {}) {
  const s = conn || need('ntfy');
  let res;
  try {
    res = await fetch(`${s.url}${path}`, { headers: { Accept: text ? '*/*' : 'application/json', ...(s.key ? { Authorization: `Bearer ${s.key}` } : {}) }, signal: AbortSignal.timeout(timeout), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`ntfy ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  if (res.status === 401 || res.status === 403) throw new UpstreamError(s.key ? 'ntfy refused that access token (or it can\'t read one of the topics)' : 'ntfy wants a sign-in for that. Make an access token and enter it.', 400);
  if (!res.ok) throw new UpstreamError(`ntfy answered ${res.status}`, res.status === 404 ? 404 : 502);
  const body = await res.text();
  if (text) return body;
  try { return JSON.parse(body); } catch { throw new UpstreamError('That doesn\'t look like ntfy', 400); }
}

export async function test(conn) {
  let h;
  try { h = await get('/v1/health', { conn, timeout: 6000 }); } catch (err) {
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like ntfy', 400);
    throw err;
  }
  if (!h || typeof h.healthy !== 'boolean') throw new UpstreamError('That doesn\'t look like ntfy', 400);
  const topics = topicsOf(conn);
  if (String(conn.topics || '').trim() && !topics.length) throw new UpstreamError('Topic names can only have letters, numbers, - and _', 400);
  if (topics.length) await get(`/${topics.join(',')}/json?poll=1&since=1m`, { conn, timeout: 6000, text: true });
  const notes = [topics.length ? `Reading ${topics.length} ${topics.length === 1 ? 'topic' : 'topics'}` : 'No topics to show picked yet'];
  // When an admin tests or saves (not the background health check), prove alerts can be sent
  if (conn.alertTopic && !conn.savedAt) {
    await publish({ title: 'SignalBox is connected', message: 'SignalBox\'s alerts will show up here.', tags: ['white_check_mark'] }, conn);
    notes.push(`Sent a test alert to ${conn.alertTopic}`);
  }
  return { version: '', note: notes.join('. ') };
}

export const overview = remember(20000, async () => {
  const s = need('ntfy');
  const topics = topicsOf(s);
  const [health, stats, lines] = await Promise.all([
    get('/v1/health').catch(() => null),
    get('/v1/stats').catch(() => null),
    topics.length ? get(`/${topics.join(',')}/json?poll=1&since=48h`, { text: true }) : '',
  ]);
  const messages = String(lines || '').split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((m) => m && m.event === 'message')
    .map((m) => ({ id: String(m.id || ''), topic: String(m.topic || ''), title: String(m.title || '').slice(0, 200), message: String(m.message || '').slice(0, 400), priority: num(m.priority, 3), tags: (m.tags || []).slice(0, 5).map(String), at: num(m.time) * 1000, click: /^https?:\/\//.test(String(m.click || '')) ? String(m.click) : '' }))
    .sort((a, b) => b.at - a.at).slice(0, 15);
  return { healthy: health ? !!health.healthy : null, total: stats ? num(stats.messages) : null, topics, messages, web: s.url };
});

/** Send one of SignalBox's own alerts to the alert topic. */
export async function publish({ title, message, priority = 3, tags = [], click = '' }, conn = null) {
  const s = conn || need('ntfy');
  if (!s.alertTopic || !TOPIC.test(s.alertTopic)) throw new UpstreamError('No alert topic is set for ntfy', 400);
  let res;
  try {
    res = await fetch(`${s.url}/`, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', ...(s.key ? { Authorization: `Bearer ${s.key}` } : {}) },
      body: JSON.stringify({ topic: s.alertTopic, title, message, priority, tags, ...(click ? { click } : {}) }),
    });
  } catch (err) {
    throw new UpstreamError(`ntfy ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  if (res.status === 401 || res.status === 403) throw new UpstreamError(`ntfy won't let SignalBox send to ${s.alertTopic}. Give the access token write access to it.`, 400);
  if (!res.ok) throw new UpstreamError(`ntfy answered ${res.status} when sending an alert`, 502);
  return true;
}
