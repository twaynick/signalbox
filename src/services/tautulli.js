// Tautulli: Plex watch history and stats. SignalBox shows plays this week, who watched most,
// the most watched movie and show, and the last few things played. Admins only.
// API: /api/v2?apikey=…&cmd=… (Settings → Web Interface → API). Checked against Tautulli's source (2026-12).

import { svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

/** One command. Tautulli wraps answers in { response: { result, message, data } }. */
async function cmd(name, params = {}, conn) {
  const s = conn || svc('tautulli');
  if (!s) throw new UpstreamError('Tautulli isn\'t connected', 400);
  const qs = new URLSearchParams({ apikey: s.key || '', cmd: name, ...params });
  let d;
  try {
    d = await request(`${s.url}/api/v2?${qs}`, { timeout: 8000, service: 'Tautulli' });
  } catch (err) {
    if (/answered 401|answered 403/.test(err.message)) throw new UpstreamError('Tautulli refused the API key. Copy it from Settings → Web Interface → API.', 400);
    if (/unreachable|timed out/.test(err.message)) throw new UpstreamError(`Can't reach Tautulli at ${s.url}`, 400);
    if (/answered 404|isn't JSON/.test(err.message)) throw new UpstreamError('That address answered, but it isn\'t Tautulli', 400);
    throw err;
  }
  const r = d && d.response;
  if (!r) throw new UpstreamError('That address answered, but it isn\'t Tautulli', 400);
  if (r.result !== 'success') {
    if (/api ?key/i.test(r.message || '')) throw new UpstreamError('Tautulli refused the API key. Copy it from Settings → Web Interface → API.', 400);
    throw new UpstreamError(`Tautulli said: ${String(r.message || 'error').slice(0, 120)}`, 502);
  }
  return r.data;
}

export async function test(conn) {
  const info = await cmd('get_tautulli_info', {}, conn);
  if (!info || !info.tautulli_version) throw new UpstreamError('That doesn\'t look like Tautulli', 400);
  return { version: String(info.tautulli_version).replace(/^v/, '') };
}

/** One Plex account's sessions between two moments, with how long each really played (pauses left out).
 *  who: { id, name }; Plex calls the server's owner 1, Tautulli knows them by their plex.tv id, so that one goes by name. */
export async function history(who, from, to) {
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const own = who.id === 1;
  if (own && !who.name) return [];
  const out = [];
  for (let start = 0; start < 50000; start += 1000) {
    const d = await cmd('get_history', { ...(own ? { user: who.name } : { user_id: String(who.id) }), grouping: '0', include_activity: '0', after: day(from - 24 * 3600e3), before: day(to + 24 * 3600e3),
      order_column: 'date', order_dir: 'desc', start: String(start), length: '1000' });
    const list = (d && d.data) || [];
    for (const h of list) {
      const at = num(h.started || h.date) * 1000;
      if (own ? String(h.user || '').toLowerCase() !== who.name.toLowerCase() : num(h.user_id) !== who.id) continue; // never anyone else's
      if (at < from || at >= to || num(h.live) || !['movie', 'episode'].includes(h.media_type)) continue;
      out.push({ type: h.media_type, ref: String(h.rating_key || ''), show: String(h.grandparent_rating_key || ''), title: String((h.media_type === 'movie' ? h.title : h.grandparent_title) || ''),
        year: h.media_type === 'movie' ? num(h.year) || null : null, season: num(h.parent_media_index), number: num(h.media_index),
        start: at, end: num(h.stopped) * 1000 || at + num(h.play_duration) * 1000, sec: num(h.play_duration ?? h.duration), done: num(h.watched_status) >= 1, on: String(h.player || '').slice(0, 60) });
    }
    if (list.length < 1000) break;
  }
  return out;
}

const rows = (stats, id) => ((stats || []).find((x) => x.stat_id === id) || {}).rows || [];

/** The dashboard card: the last 7 days. */
export const week = remember(5 * 60000, async () => {
  const [stats, byDate, hist] = await Promise.all([
    cmd('get_home_stats', { time_range: '7', stats_count: '5', stats_type: 'plays' }),
    cmd('get_plays_by_date', { time_range: '7', y_axis: 'plays' }).catch(() => null),
    cmd('get_history', { length: '6', order_column: 'date', order_dir: 'desc' }).catch(() => null),
  ]);
  const series = (byDate && byDate.series) || [];
  const days = (byDate && byDate.categories) || [];
  const perDay = days.map((d, i) => ({ day: d, plays: series.reduce((a, s) => a + num((s.data || [])[i]), 0) }));
  const users = rows(stats, 'top_users').map((u) => ({ name: u.friendly_name || u.user || '', plays: num(u.total_plays), hours: Math.round(num(u.total_duration) / 360) / 10 }));
  const top = (id) => { const r = rows(stats, id)[0]; return r ? { title: r.title || r.grandparent_title || '', year: num(r.year) || null, plays: num(r.total_plays) } : null; };
  return {
    plays: perDay.length ? perDay.reduce((a, d) => a + d.plays, 0) : users.reduce((a, u) => a + u.plays, 0),
    perDay,
    users,
    topMovie: top('top_movies'),
    topShow: top('top_tv'),
    recent: (((hist && hist.data) || [])).map((h) => ({
      user: h.friendly_name || h.user || '', title: h.media_type === 'episode' ? `${h.grandparent_title || ''} · ${h.title || ''}` : `${h.title || h.full_title || ''}${h.year ? ` (${h.year})` : ''}`,
      at: num(h.date) * 1000, watchedPct: num(h.percent_complete),
    })),
  };
});
