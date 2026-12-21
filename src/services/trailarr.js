// Trailarr: downloads trailers for what Radarr and Sonarr have and saves them next to each movie and show,
// named the way Plex expects ("Title (Year)-trailer.mkv"). SignalBox already plays those files on the web and
// every TV, so Trailarr is how a server gets trailers that start right away. SignalBox shows how far along it
// is, and can ask it for one title's trailer (the Trailer button on a TV, or an admin's "Get the trailer").
// API: /api/v1/..., X-API-KEY header (Trailarr → Settings → About → API Key). Checked against Trailarr's source (2026-12).

import { need, links } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, base, tested, str } from './kit.js';
import { allMovies, allShows } from '../library.js';

const { remember, clear } = cacheSet();
export const clearCaches = () => clear();

function call(path, conn, opts = {}) {
  const s = conn || need('trailarr');
  return request(`${base(s)}/api/v1${path}`, { timeout: 8000, ...opts, service: 'Trailarr', headers: { 'X-API-KEY': s.key || '' } });
}

export function test(conn) {
  return tested(async () => {
    const st = await call('/settings/', conn);
    if (!st || typeof st !== 'object' || !('version' in st || 'api_key' in st)) throw new UpstreamError('That doesn\'t look like Trailarr', 400);
    return { version: str(st.version, 20) };
  }, { name: 'Trailarr', refused: 'Trailarr didn\'t accept that API key. Copy it from Trailarr → Settings → About.', notIt: 'That doesn\'t look like Trailarr (it\'s usually port 7889)' });
}

const allMedia = remember(60000, async () => {
  const list = await call('/media/all_raw', null, { timeout: 15000 });
  return Array.isArray(list) ? list : [];
});

/** The dashboard card: how many trailers it has, what it's getting now, and what keeps failing (with Trailarr's reason) */
export const card = remember(2 * 60000, async () => {
  const [stats, downloading, failing, media] = await Promise.all([
    call('/settings/stats'),
    call('/media/downloading').catch(() => []),
    call('/media/failing').catch(() => []),
    allMedia().catch(() => []),
  ]);
  const titles = new Map(media.map((m) => [num(m.id), `${str(m.title)}${m.year ? ` (${num(m.year)})` : ''}`]));
  const total = num(stats && stats.movies_count) + num(stats && stats.series_count);
  const have = num(stats && (stats.trailers_detected || stats.trailers_downloaded));
  const now = (Array.isArray(downloading) ? downloading : []).filter((d) => !d.queued);
  const waiting = (Array.isArray(downloading) ? downloading : []).filter((d) => d.queued);
  const bad = Array.isArray(failing) ? failing : [];
  return {
    sum: total ? `${have} of ${total} have one` : `${have} trailers`,
    stats: [
      { label: 'Movies', value: String(num(stats && stats.movies_count)) },
      { label: 'Shows', value: String(num(stats && stats.series_count)) },
      { label: 'With a trailer', value: String(have), tone: 'ok' },
      { label: 'Keep failing', value: String(bad.length), tone: bad.length ? 'warn' : 'ok' },
    ],
    sections: [
      { title: 'Getting now', rows: [...now, ...waiting].slice(0, 6).map((d) => ({ title: titles.get(num(d.media_id)) || `Item ${num(d.media_id)}`, right: d.queued ? 'Waiting' : 'Downloading', tone: d.queued ? 'muted' : undefined })), empty: 'Nothing downloading right now.' },
      { title: 'Keep failing', rows: bad.slice(0, 6).map((f) => ({ title: `${str(f.title)}${f.season != null ? ` · Season ${num(f.season)}` : ''}`, sub: str(f.last_error || 'No reason given', 160).replace(/→/g, '>'), right: `${num(f.attempt_count)} tries`, tone: 'warn' })), empty: 'Every download worked.' },
    ],
    links: links('trailarr'),
  };
});

/** Trailarr's own item for a Radarr movie or Sonarr show (matched by TMDB/TVDB id, then by title and year) */
async function itemFor(kind, libraryId) {
  const list = kind === 'movie' ? await allMovies() : await allShows();
  const x = list.find((y) => y.id === Number(libraryId));
  if (!x) throw new UpstreamError(`That ${kind} isn't in ${kind === 'movie' ? 'Radarr' : 'Sonarr'}`, 404);
  const isMovie = kind === 'movie';
  const ids = new Set([x.tmdbId, x.tvdbId, x.imdbId].filter(Boolean).map(String));
  const media = (await allMedia()).filter((m) => !!m.is_movie === isMovie);
  const hit = media.find((m) => ids.has(String(m.txdb_id)) || (m.imdb_id && ids.has(String(m.imdb_id))))
    || media.find((m) => num(m.arr_id) === x.id)
    || media.find((m) => String(m.title).toLowerCase() === String(x.title).toLowerCase() && num(m.year) === num(x.year));
  if (!hit) throw new UpstreamError(`Trailarr doesn't have ${x.title} yet. It picks up new titles from ${isMovie ? 'Radarr' : 'Sonarr'} on its next sync.`, 404);
  return { item: hit, title: x.title, known: x.trailer || '' };
}

/** Asks Trailarr for one title's trailer, with its trailer profile for movies or shows (the highest priority one turned on).
 *  ytId: the YouTube video SignalBox already knows for it, so Trailarr gets the same one people see on the web. */
export async function getTrailer(kind, libraryId, ytId) {
  const { item, title, known } = await itemFor(kind, libraryId);
  if (!ytId) ytId = known;
  const isMovie = kind === 'movie';
  const profiles = await call('/trailerprofiles/');
  const fits = (Array.isArray(profiles) ? profiles : [])
    .filter((p) => p && p.enabled !== false && (p.for_movies === undefined || !!p.for_movies === isMovie) && !p.per_season && String(p.video_type || 'trailer').toLowerCase() === 'trailer')
    .sort((a, b) => num(b.priority) - num(a.priority));
  if (!fits.length) throw new UpstreamError(`Trailarr has no trailer profile for ${isMovie ? 'movies' : 'shows'} turned on. Add one under Trailarr → Settings → Profiles.`, 409);
  const q = new URLSearchParams({ profile_id: String(fits[0].id) });
  if (/^[\w-]{6,20}$/.test(ytId || '')) q.set('yt_id', ytId);
  try {
    await call(`/media/${num(item.id)}/download?${q}`, null, { method: 'POST', timeout: 15000 });
  } catch (err) {
    if (/answered 409/.test(err.message)) throw new UpstreamError('Trailarr says its profile doesn\'t suit this title', 409);
    throw err;
  }
  clear();
  return { ok: true, message: `Trailarr is getting the trailer for ${title}`, title };
}

/** Trailarr's last error for this title, if it keeps failing ("" when it isn't on that list) */
export async function whyFailed(kind, libraryId) {
  const { item } = await itemFor(kind, libraryId);
  const bad = await call('/media/failing');
  const f = (Array.isArray(bad) ? bad : []).find((x) => num(x.media_id) === num(item.id));
  return f ? `Trailarr couldn't get it: ${str(f.last_error || 'no reason given', 160)}` : '';
}
