// Who's in a show, and in one episode of it. Sonarr has no cast lists, so the first of these that answers:
//   Seerr or TMDB itself (with the optional key from Settings → Video playback), or TVmaze, which needs no account.
//   Guest stars, directors and writers of an episode: TMDB with a key, else TVmaze (Seerr doesn't have them).
// People from TMDB go by their TMDB id, like everywhere else; people from TVmaze by "tvmaze-123" (people.js sorts those out).

import { svc } from './services/catalog.js';
import * as seerr from './services/seerr.js';
import * as library from './library.js';
import { tmdb } from './trailers.js';
import { cached, num, request, UpstreamError } from './util.js';

const DAY = 86400e3;
const MANY = 20;

/* ---------- TVmaze ---------- */

export const tvmazeBase = () => (process.env.SB_TVMAZE_URL || 'https://api.tvmaze.com').replace(/\/+$/, '');
export const tvmaze = (path) => request(`${tvmazeBase()}${path}`, { service: 'TVmaze', timeout: 8000 });
const TVMAZE_IMG = 'https://static.tvmaze.com/';
export const tvmazeImage = (x) => { const u = x && x.image && x.image.medium; return u && u.startsWith(TVMAZE_IMG) ? u : null; };

function tvmazePeople(list) {
  const out = new Map();
  for (const c of list || []) {
    const p = c.person;
    if (!p || !num(p.id) || !p.name) continue;
    const role = c.self ? 'Self' : `${(c.character && c.character.name) || ''}${c.voice ? ' (voice)' : ''}`.trim();
    const seen = out.get(p.id);
    if (seen) { if (role && !seen.role.includes(role)) seen.role = [seen.role, role].filter(Boolean).join(' / '); continue; }
    out.set(p.id, { id: `tvmaze-${num(p.id)}`, name: String(p.name), role, photo: tvmazeImage(p) });
  }
  return [...out.values()].slice(0, MANY);
}

/** A show there, with its cast and episodes, or null when TVmaze doesn't have it. Its lookup answers with a redirect to the show. */
const tvmazeShow = cached(DAY, async (tvdbId) => {
  const r = await request(`${tvmazeBase()}/lookup/shows?thetvdb=${num(tvdbId)}`, { service: 'TVmaze', timeout: 8000, raw: true });
  await r.body?.cancel();
  if (r.status === 404) return null;
  const id = /\/shows\/(\d+)$/.exec(r.headers.get('location') || '');
  if (!id) throw new UpstreamError(`TVmaze answered ${r.status}`, 502);
  const d = await tvmaze(`/shows/${id[1]}?embed[]=cast&embed[]=episodes`);
  const e = (d && d._embedded) || {};
  return {
    cast: tvmazePeople(e.cast),
    episodes: (e.episodes || []).map((x) => ({ id: num(x.id), season: num(x.season), number: num(x.number), title: String(x.name || ''), at: Date.parse(x.airstamp || x.airdate) || 0 })),
  };
});

/* ---------- One show ---------- */

/** { cast, from }: from is seerr, tmdb or tvmaze. Kept a day; a source that's down is asked again next time. */
export const showCast = cached(DAY, async (tmdbId, tvdbId) => {
  let error = null;
  for (const [from, ready, ask] of [
    ['seerr', tmdbId && svc('seerr'), () => seerr.cast('show', tmdbId)],
    ['tmdb', tmdbId && tmdb.ready(), () => tmdb.cast('show', tmdbId)],
    ['tvmaze', tvdbId, async () => ((await tvmazeShow(tvdbId)) || { cast: [] }).cast],
  ]) {
    if (!ready) continue;
    try {
      const cast = await ask();
      if (cast.length) return { cast, from };
    } catch (err) { error = error || err; }
  }
  if (error) throw error;
  return { cast: [], from: null };
});

/* ---------- One episode ---------- */

const near = (a, b) => Math.abs(a - b) < 2 * DAY;
const crewOf = (list) => {
  const pick = (re) => [...new Set(list.filter((c) => re.test(c.job)).map((c) => c.name))].slice(0, 4);
  return { directors: pick(/^director$/i), writers: pick(/^(writer|teleplay|screenplay|story)$/i) };
};

/** Sonarr numbers episodes like TheTVDB, and the others can split or order a season differently. An episode with the
 *  right number but another air date is a different one, so then nothing is shown rather than the wrong people. */
async function fromTmdb(show, ep) {
  const d = await tmdb.episode(show.tmdbId, ep.season, ep.number);
  if (!d || (d.at && ep.at && !near(d.at, ep.at))) return null;
  return { guests: d.guests.slice(0, MANY), cast: d.cast, ...crewOf(d.crew), from: 'tmdb' };
}

async function fromTvmaze(show, ep) {
  const s = await tvmazeShow(show.tvdbId);
  if (!s) return null;
  const sameDay = s.episodes.filter((x) => x.at && ep.at && near(x.at, ep.at));
  const byNumber = s.episodes.find((x) => x.season === ep.season && x.number === ep.number);
  const name = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const hit = byNumber && (!byNumber.at || !ep.at || near(byNumber.at, ep.at)) ? byNumber
    : sameDay.find((x) => name(x.title) && name(x.title) === name(ep.title)) || (sameDay.length === 1 ? sameDay[0] : null);
  if (!hit) return null;
  const d = await tvmaze(`/episodes/${hit.id}?embed[]=guestcast&embed[]=guestcrew`);
  const e = (d && d._embedded) || {};
  return { guests: tvmazePeople(e.guestcast), cast: [], ...crewOf((e.guestcrew || []).filter((c) => c.person).map((c) => ({ job: c.guestCrewType || '', name: c.person.name }))), from: 'tvmaze' };
}

const episodeCredits = cached(DAY, async (show, ep) => {
  let error = null;
  for (const [ready, ask] of [[show.tmdbId && tmdb.ready(), fromTmdb], [show.tvdbId, fromTvmaze]]) {
    if (!ready) continue;
    try {
      const r = await ask(show, ep);
      if (r && (r.guests.length || r.cast.length || r.directors.length || r.writers.length)) return r;
    } catch (err) { error = error || err; }
  }
  if (error) throw error;
  return { guests: [], cast: [], directors: [], writers: [], from: null };
});

/** Seerr or a key was added or removed: ask again */
export const clearCaches = () => { showCast.clear(); episodeCredits.clear(); tvmazeShow.clear(); };

/* ---------- What the pages ask for ---------- */

export async function forShow(user, id) {
  const s = await library.showFor(user, id);
  const r = await showCast(s.tmdbId, s.tvdbId);
  return { cast: r.cast, credit: r.from === 'tvmaze' ? 'tvmaze' : null };
}

/** Guest stars first; the show's own cast after them, without anyone twice. */
export async function forEpisode(user, id) {
  const s = await library.showFor(user, await library.seriesOf(id));
  const e = (await library.episodesOf(s.id)).find((x) => x.id === Number(id));
  if (!e) throw new UpstreamError('That episode isn\'t in Sonarr', 404);
  const none = { guests: [], cast: [], directors: [], writers: [], from: null };
  const [ep, main] = await Promise.all([
    episodeCredits({ tmdbId: s.tmdbId, tvdbId: s.tvdbId }, { season: e.season, number: e.number, title: e.title, at: Date.parse(e.airDate) || 0 }).catch(() => none),
    showCast(s.tmdbId, s.tvdbId).catch(() => ({ cast: [], from: null })),
  ]);
  const name = (p) => p.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '') || p.name;
  const regulars = ep.cast.length ? { cast: ep.cast, from: ep.from } : main;
  // TVmaze lists a regular as a guest in the episodes where they were billed as one: they belong with the cast
  const known = new Set(regulars.cast.map(name));
  const guests = ep.guests.filter((p) => !known.has(name(p)));
  return { guests, cast: regulars.cast, directors: ep.directors, writers: ep.writers, credit: ep.from === 'tvmaze' || regulars.from === 'tvmaze' ? 'tvmaze' : null };
}
