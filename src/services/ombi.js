// Ombi as another request source on the Requests page, like Seerr: its movie and TV requests next to
// SignalBox's own, with approve and deny for the pending ones. API: /api/v1, ApiKey header
// (Ombi → Settings → Ombi → Ombi Configuration → API Key).

import { svc } from './catalog.js';
import { isInt, num, request, UpstreamError } from '../util.js';
import { cacheSet, base, tested, str } from './kit.js';

const { remember, clear } = cacheSet();
export const clearCaches = clear;

function call(path, { conn, method = 'GET', body } = {}) {
  const s = conn || svc('ombi');
  if (!s) throw new UpstreamError('Ombi isn\'t connected', 400);
  return request(`${base(s)}/api/v1${path}`, { method, body, timeout: 8000, service: 'Ombi', headers: { ApiKey: s.key || '' } });
}

export function test(conn) {
  return tested(async () => {
    const n = await call('/Request/movie/total', { conn });
    if (typeof n !== 'number') throw new UpstreamError('That doesn\'t look like Ombi', 400);
    const st = await call('/Status/info', { conn }).catch(() => null);
    return { version: str(st && st.version, 20) };
  }, { name: 'Ombi', refused: 'Ombi refused that API key. Copy it from Settings → Ombi → API Key.', notIt: 'That doesn\'t look like Ombi (it\'s usually port 3579)' });
}

const POSTER = (p) => (p && /^\/[\w.-]+$/.test(p) ? `https://image.tmdb.org/t/p/w500${p}` : null);
const state = (r) => (r.denied ? 'denied' : r.approved || r.available ? 'approved' : 'pending');
const who = (u) => ({ name: str((u && (u.alias || u.userName)) || '', 60) });

/** All of them, in the shape synced.js expects. */
export const everything = remember(30000, async () => {
  const [movies, tv] = await Promise.all([call('/Request/movie'), call('/Request/tvlite').catch(() => call('/Request/tv'))]);
  const out = [];
  for (const r of (Array.isArray(movies) ? movies : [])) {
    out.push({
      source: 'ombi', sourceId: `m${num(r.id)}`, ombiId: num(r.id), ombiKind: 'movie',
      type: 'movie', title: str(r.title || `TMDB ${r.theMovieDbId}`), year: num(String(r.releaseDate || '').slice(0, 4)) || null, poster: POSTER(r.posterPath),
      ids: { tmdb: num(r.theMovieDbId) || undefined, imdb: r.imdbId || undefined },
      status: state(r), failed: false, createdAt: Date.parse(r.requestedDate) || 0, who: who(r.requestedUser),
    });
  }
  // A TV request holds one child request per person; each child is approved or denied on its own
  for (const t of (Array.isArray(tv) ? tv : [])) {
    for (const c of t.childRequests || []) {
      out.push({
        source: 'ombi', sourceId: `t${num(c.id)}`, ombiId: num(c.id), ombiKind: 'tv',
        type: 'show', title: str(t.title || `TVDB ${t.tvDbId}`), year: num(String(t.releaseDate || '').slice(0, 4)) || null, poster: POSTER(t.posterPath),
        ids: { tvdb: num(t.tvDbId) || undefined, tmdb: num(t.externalProviderId) || undefined, imdb: t.imdbId || undefined },
        seasons: (c.seasonRequests || []).map((s) => num(s.seasonNumber)).filter((n) => n > 0),
        status: state(c), failed: false, createdAt: Date.parse(c.requestedDate) || 0, who: who(c.requestedUser),
      });
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
});
/** The newest ones, for the Requests page */
export const requests = async () => (await everything()).slice(0, 150);

/** kind is movie or tv; id is the movie request id or the TV child request id. */
export async function decide(kind, id, what, note) {
  if (!isInt(id) || !['movie', 'tv'].includes(kind)) throw new UpstreamError('Bad request id', 400);
  const r = what === 'approve'
    ? await call(`/Request/${kind}/approve`, { method: 'POST', body: { id: Number(id) } })
    : await call(`/Request/${kind}/deny`, { method: 'PUT', body: { id: Number(id), reason: str(note, 200) } });
  if (r && r.isError) throw new UpstreamError(`Ombi said: ${str(r.errorMessage || r.message || 'it couldn\'t do that', 160)}`, 502);
  clear();
  return { ok: true };
}
