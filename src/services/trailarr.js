// Trailarr: downloads trailers for what Radarr and Sonarr have and saves them next to each movie and show,
// named the way Plex expects ("Title (Year)-trailer.mkv"). SignalBox already plays those files on the web and
// every TV, so Trailarr is how a server gets trailers that start right away. SignalBox shows how far along it
// is, and can ask it for one title's trailer (the Trailer button on a TV, or an admin's "Get the trailer").
// API: /api/v1/..., X-API-KEY header (Trailarr → Settings → About → API Key). Checked against Trailarr's source (2026-12).

import { need, links } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, base, tested, str } from './kit.js';
import { allMovies, allShows } from '../library.js';

const YT = /^[\w-]{6,20}$/;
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

const forTrailers = (list, isMovie) => (Array.isArray(list) ? list : [])
  .filter((p) => p && !isNo(p.enabled) && (p.for_movies === undefined || !!p.for_movies === isMovie) && String(p.video_type || 'trailer').toLowerCase() === 'trailer');

/** Trailarr's trailer profile for movies or shows: the highest priority one turned on */
async function profileFor(isMovie) {
  const fits = forTrailers(await call('/trailerprofiles/'), isMovie).filter((p) => !p.per_season).sort((a, b) => num(b.priority) - num(a.priority));
  if (!fits.length) throw new UpstreamError(`Trailarr has no trailer profile for ${isMovie ? 'movies' : 'shows'} turned on. Add one under Trailarr → Settings → Profiles.`, 409);
  return fits[0];
}

/** Asks Trailarr for one title's trailer.
 *  ytId: the YouTube video SignalBox already knows for it, so Trailarr gets the same one people see on the web. A show
 *  always needs one: left to itself Trailarr takes the first search result, which can be anything with that name. */
export async function getTrailer(kind, libraryId, ytId) {
  const { item, title, known } = await itemFor(kind, libraryId);
  if (!ytId) ytId = known;
  const isMovie = kind === 'movie';
  if (!isMovie && !YT.test(ytId || '')) throw new UpstreamError(`SignalBox couldn't find a trailer that's sure to be for ${title}. An admin can pick one with "Choose the trailer" in the show's ⋯ menu.`, 404);
  const profile = await profileFor(isMovie);
  const q = new URLSearchParams({ profile_id: String(profile.id) });
  if (YT.test(ytId || '')) q.set('yt_id', ytId);
  try {
    await call(`/media/${num(item.id)}/download?${q}`, null, { method: 'POST', timeout: 15000 });
  } catch (err) {
    if (/answered 409/.test(err.message)) throw new UpstreamError('Trailarr says its profile doesn\'t suit this title', 409);
    throw err;
  }
  clear();
  return { ok: true, message: `Trailarr is getting the trailer for ${title}`, title };
}

// Trailarr's "raw" lists come straight from its database, where yes and no are 1 and 0. Older versions leave some out.
const isNo = (v) => v === false || v === 0 || v === '0' || v === 'false';
const videoOf = (d) => (YT.test(d.youtube_id || '') && d.youtube_id !== 'unknown0000' ? d.youtube_id : null);

/** The trailers Trailarr has for whole movies or shows (not one season's): { files: [{ item, path, video }], lost: [{ item }] }.
 *  video is null when Trailarr doesn't know which one it is. Trailarr keeps a line for every trailer it ever had, also
 *  after it's deleted: those aren't files. `lost` has the titles where nothing but such lines is left. */
export async function trailerFiles(kind) {
  const isMovie = kind === 'movie';
  const [media, rows] = await Promise.all([allMedia(), call('/media/downloads_raw', null, { timeout: 15000 })]);
  const items = new Map(media.filter((m) => !!m.is_movie === isMovie).map((m) => [num(m.id), m]));
  const mine = (Array.isArray(rows) ? rows : [])
    .filter((d) => d && items.has(num(d.media_id)) && d.season_number == null && String(d.video_type || 'trailer').toLowerCase() === 'trailer');
  const at = new Map(); // one file can have several lines: the newest one counts
  for (const d of [...mine].sort((a, b) => num(a.id) - num(b.id))) if (!isNo(d.file_exists)) at.set(`${num(d.media_id)}|${d.path || ''}`, d);
  const files = [...at.values()].map((d) => ({
    item: items.get(num(d.media_id)), path: String(d.path || ''), video: videoOf(d),
    size: num(d.size), seconds: num(d.duration), height: num(d.resolution), channel: d.youtube_channel && d.youtube_channel !== 'unknownchannel' ? str(d.youtube_channel, 80) : '', added: Date.parse(d.added_at) || 0,
  }));
  const have = new Set(files.map((f) => num(f.item.id)));
  const lost = [...new Set(mine.map((d) => num(d.media_id)))].filter((id) => !have.has(id)).map((id) => ({ item: items.get(id) }));
  return { files, lost };
}

/** Trailarr looks in a title's folder again, so a file someone deleted outside Trailarr is gone from its list too */
export const rescan = (itemId) => call(`/media/${num(itemId)}/rescan_files`, null, { method: 'POST', timeout: 20000 }).catch(() => null);

/** Tells Trailarr which video is a show's trailer. It tries that one before anything else. */
async function setVideo(itemId, ytId, language = '') {
  const q = new URLSearchParams({ yt_id: ytId });
  if (language) q.set('language', language);
  try {
    await call(`/media/${num(itemId)}/videos?${q}`, null, { method: 'POST' });
  } catch (err) {
    if (/answered 409/.test(err.message)) return; // TMDB lists it, so Trailarr has it already
    if (!/answered 40[45]/.test(err.message)) throw err;
    await call(`/media/${num(itemId)}/update?${new URLSearchParams({ yt_id: ytId })}`, null, { method: 'POST' }); // before Trailarr 0.13
  }
}

/** Puts another trailer in place of the one Trailarr saved for a movie or show. ytId null: only takes the old one away.
 *  Files Trailarr didn't download itself are never touched; `left` says how many of those there are.
 *  getting: Trailarr was asked to download it, which takes a while and can still go wrong (see progress()).
 *  monitor: false keeps Trailarr from getting one by itself later, true lets it again, undefined leaves that as it is. */
export async function replaceTrailer(kind, libraryId, ytId, monitor) {
  const { item, title } = await itemFor(kind, libraryId);
  if (ytId) await profileFor(kind === 'movie'); // nothing is deleted when Trailarr couldn't get the new one
  if (monitor !== undefined) await call(`/media/${num(item.id)}/monitor?monitor=${monitor}`, null, { method: 'POST' });
  const filesNow = async () => (await trailerFiles(kind)).files.filter((d) => num(d.item.id) === num(item.id));
  const isOld = (d) => d.video && d.video !== ytId && d.path;
  let files = await filesNow();
  if (ytId) await setVideo(item.id, ytId);
  const old = files.filter(isOld);
  let missed = false;
  for (const d of old) {
    const ok = await call(`/files/delete?${new URLSearchParams({ path: d.path, media_id: String(num(item.id)) })}`, null, { method: 'DELETE', timeout: 15000 });
    if (ok === false) missed = true;
  }
  if (missed) {
    // Trailarr answers the same for "it's already gone" and "I'm not allowed to", so let it look at the folder
    await rescan(item.id);
    files = await filesNow();
    if (files.some(isOld)) throw new UpstreamError(`Trailarr couldn't delete the old trailer for ${title}. Check that it's allowed to change files in that folder.`, 502);
  }
  // Trailarr remembers the videos it found by searching and would try the wrong one again some day
  for (const v of new Set(old.map((d) => d.video))) await call(`/media/${num(item.id)}/videos/${v}`, null, { method: 'DELETE' }).catch(() => null);
  const getting = !!ytId && !files.some((d) => d.video === ytId);
  const mark = getting ? await lastLog() : 0;
  if (getting) await getTrailer(kind, libraryId, ytId);
  clear();
  return { title, item: num(item.id), getting, mark, left: files.filter((d) => !d.video).length };
}

const lastLog = async () => num(((await call('/logs/raw?limit=1&level=INFO').catch(() => null)) || [])[0]?.id);

/** How far Trailarr is with what it was asked for: { has(item, ytId), now: Map(item → "waiting" | "downloading") } */
export async function progress() {
  const [rows, going] = await Promise.all([call('/media/downloads_raw', null, { timeout: 15000 }), call('/media/downloading')]);
  const there = new Set((Array.isArray(rows) ? rows : []).filter((d) => d && !isNo(d.file_exists)).map((d) => `${num(d.media_id)}|${d.youtube_id}`));
  return { has: (item, ytId) => there.has(`${item}|${ytId}`), now: new Map((Array.isArray(going) ? going : []).map((d) => [num(d.media_id), d.queued ? 'waiting' : 'downloading'])) };
}

/** What Trailarr's log says went wrong with a title since `mark`, or "" */
export async function whyNot(item, mark) {
  const list = await call('/logs/raw?level=ERROR&limit=200').catch(() => null);
  const mine = (Array.isArray(list) ? list : []).filter((l) => num(l.mediaid) === item && num(l.id) > mark).sort((a, b) => num(a.id) - num(b.id));
  return mine.length ? str(mine[0].message, 240) : '';
}

const canStop = (p) => typeof p.search_youtube === 'boolean';
/** Does Trailarr search YouTube by itself for movie or show trailers? { guessing, can }. can: false when this Trailarr is too old to be told not to. */
export async function guessing(kind) {
  const list = forTrailers(await call('/trailerprofiles/'), kind === 'movie');
  return { guessing: list.some((p) => !canStop(p) || p.search_youtube || p.always_search === true), can: list.length > 0 && list.every(canStop), language: list.map((p) => String(p.language || '')) };
}
/** Turns that searching off, or on again, in every profile for movie or show trailers. `always`: the profiles that had Always Search on. */
export async function setGuessing(kind, on, always = []) {
  const list = forTrailers(await call('/trailerprofiles/'), kind === 'movie');
  if (!list.length) throw new UpstreamError(`Trailarr has no trailer profile for ${kind === 'movie' ? 'movies' : 'shows'} turned on`, 409);
  if (!list.every(canStop)) throw new UpstreamError('Trailarr can only do that from version 0.14 on. Update Trailarr first.', 409);
  const set = (id, key, value) => call(`/trailerprofiles/${num(id)}/setting`, null, { method: 'POST', body: { key, value } });
  const had = [];
  for (const p of list) {
    if (!!p.search_youtube !== on) await set(p.id, 'search_youtube', on);
    if (!on && p.always_search) { had.push(num(p.id)); await set(p.id, 'always_search', false); }
    if (on && always.includes(num(p.id)) && !p.always_search) await set(p.id, 'always_search', true);
  }
  return had;
}

const told = new Map(); // Trailarr's id → when it was given a video, or when none was found (looked for again after a day)
/** Gives Trailarr the right video for titles it's still looking for. find(x) → a video id or null; x: one from Radarr or Sonarr. */
export async function handOver(kind, find, max = 40) {
  const st = await guessing(kind);
  if (st.guessing) return 0; // only when it's been told to leave them to SignalBox
  const language = st.language.every((l) => l === 'en') && st.language.length ? 'en' : '';
  const have = new Set((await trailerFiles(kind)).files.map((d) => num(d.item.id)));
  const want = (await allMedia()).filter((m) => !!m.is_movie === (kind === 'movie') && !isNo(m.monitor) && !have.has(num(m.id)));
  const list = kind === 'movie' ? await allMovies() : await allShows();
  let n = 0;
  for (const m of want) {
    if (n >= max) break;
    const x = titleOf(kind, m, list);
    if (!x || Date.now() - (told.get(num(m.id)) || 0) < 24 * 3600e3) continue;
    n++;
    const yt = await find(x).catch(() => null);
    try { if (yt) await setVideo(m.id, yt, language); told.set(num(m.id), Date.now()); } catch { /* next time */ }
  }
  return n;
}
/** The Radarr movie or Sonarr show behind one of Trailarr's items */
export function titleOf(kind, item, list) {
  const id = kind === 'movie' ? 'tmdbId' : 'tvdbId';
  return list.find((x) => (x[id] && String(x[id]) === String(item.txdb_id)) || (x.imdbId && x.imdbId === item.imdb_id)) || null;
}

/** Trailarr's last error for this title, if it keeps failing ("" when it isn't on that list) */
export async function whyFailed(kind, libraryId) {
  const { item } = await itemFor(kind, libraryId);
  const bad = await call('/media/failing');
  const f = (Array.isArray(bad) ? bad : []).find((x) => num(x.media_id) === num(item.id));
  return f ? `Trailarr couldn't get it: ${str(f.last_error || 'no reason given', 160)}` : '';
}
