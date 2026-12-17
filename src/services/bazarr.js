// Bazarr: subtitles for what Radarr and Sonarr have. SignalBox shows what's missing, which subtitles each
// movie and episode has, and lets admins ask Bazarr to look for the missing ones.
// API: /api/..., X-API-KEY header (Settings → General → Security). Checked against Bazarr's source (2026-12).

import { svc } from './catalog.js';
import { cached, isInt, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, conn, opts = {}) {
  const s = conn || svc('bazarr');
  if (!s) throw new UpstreamError('Bazarr isn\'t connected', 400);
  return request(`${s.url}/api${path}`, { timeout: 5000, ...opts, service: 'Bazarr', headers: { 'X-API-KEY': s.key || '' } });
}

function friendly(err, conn) {
  if (/answered 401|answered 403/.test(err.message)) return new UpstreamError('Bazarr refused the API key. Copy it from Settings → General → Security.', 400);
  if (/unreachable|timed out/.test(err.message)) return new UpstreamError(`Can't reach Bazarr at ${conn.url}`, 400);
  if (/answered 404|isn't JSON/.test(err.message)) return new UpstreamError('That address answered, but it isn\'t Bazarr', 400);
  return err;
}

export async function test(conn) {
  try {
    const st = await call('/system/status', conn);
    const d = st && st.data;
    if (!d || !d.bazarr_version) throw new UpstreamError('That doesn\'t look like Bazarr', 400);
    const b = await call('/badges', conn);
    return { version: String(d.bazarr_version).replace(/^v/, ''), missing: num(b && b.movies) + num(b && b.episodes) };
  } catch (err) {
    throw friendly(err, conn);
  }
}

/** A subtitle as a short label: "EN", "EN · Forced", "EN · HI". */
const lang = (s) => ({
  code: String(s.code2 || s.code3 || s.name || '?').toUpperCase().slice(0, 3), name: String(s.name || ''),
  forced: !!s.forced, hi: !!s.hi,
});
const subs = (x) => ({
  have: [...new Map((x.subtitles || []).map(lang).map((l) => [`${l.code}${l.forced ? 'f' : ''}${l.hi ? 'h' : ''}`, l])).values()],
  missing: (x.missing_subtitles || []).map(lang),
});

/** Counts for the dashboard: movies and episodes missing subtitles, providers having trouble. */
export const overview = remember(60000, async () => {
  const [b, movies, episodes] = await Promise.all([
    call('/badges'),
    call('/movies/wanted?start=0&length=5').catch(() => null),
    call('/episodes/wanted?start=0&length=5').catch(() => null),
  ]);
  return {
    movies: num(b && b.movies), episodes: num(b && b.episodes), providers: num(b && b.providers),
    wanted: [
      ...((movies && movies.data) || []).map((m) => ({ kind: 'movie', libraryId: num(m.radarrId) || null, title: m.title || '', missing: (m.missing_subtitles || []).map(lang) })),
      ...((episodes && episodes.data) || []).map((e) => ({ kind: 'show', libraryId: num(e.sonarrSeriesId) || null, title: `${e.seriesTitle || ''} · ${e.episode_number || ''}`.trim(), missing: (e.missing_subtitles || []).map(lang) })),
    ].slice(0, 6),
  };
});

/** Subtitles for one movie (Radarr id), or every episode of a show (Sonarr id). */
export const forMovie = remember(30000, async (radarrId) => {
  if (!isInt(radarrId)) throw new UpstreamError('Bad id', 400);
  const d = await call(`/movies?radarrid%5B%5D=${radarrId}`);
  const m = ((d && d.data) || [])[0];
  return m ? subs(m) : null;
});

export const forShow = remember(30000, async (sonarrId) => {
  if (!isInt(sonarrId)) throw new UpstreamError('Bad id', 400);
  const d = await call(`/episodes?seriesid%5B%5D=${sonarrId}`, null, { timeout: 8000 });
  const eps = ((d && d.data) || []).map((e) => ({ season: num(e.season), number: num(e.episode), episodeId: num(e.sonarrEpisodeId), ...subs(e) }));
  return { episodes: eps, missingEpisodes: eps.filter((e) => e.missing.length).length };
});

/** Ask Bazarr to look for missing subtitles: one movie, one show, or everything it wants. */
export async function search(kind, id) {
  if (kind === 'all') {
    await Promise.all([call('/movies?action=search-wanted', null, { method: 'PATCH' }), call('/series?action=search-wanted', null, { method: 'PATCH' })]);
    clearCaches();
    return { ok: true, message: 'Bazarr is looking for every missing subtitle' };
  }
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const path = kind === 'movie' ? `/movies?radarrid=${id}&action=search-missing` : `/series?seriesid=${id}&action=search-missing`;
  try {
    await call(path, null, { method: 'PATCH', timeout: 120000 });
  } catch (err) {
    if (/answered 500/.test(err.message)) throw new UpstreamError('Bazarr couldn\'t find the file. Check its path mappings in Bazarr → Settings.', 502);
    throw err;
  }
  clearCaches();
  return { ok: true, message: 'Bazarr looked for missing subtitles' };
}
