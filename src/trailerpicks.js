// What an admin chose as a title's trailer: a YouTube video id, or "none" for no trailer at all. Shows are kept by their
// TheTVDB id and movies by their TMDB id (with an "m", since the two can be the same number).

import * as store from './store.js';

const all = () => (store.get().trailers || {}).picked || {};
const key = (kind, extId) => (kind === 'movie' ? `m${Number(extId)}` : String(Number(extId)));

export const pickOf = (kind, extId) => all()[key(kind, extId)] || null;
export function pick(kind, extId, video) {
  const db = store.get();
  db.trailers = db.trailers || {};
  db.trailers.picked = { ...all() };
  if (video) db.trailers.picked[key(kind, extId)] = video; else delete db.trailers.picked[key(kind, extId)];
  store.save();
}
/** A movie's trailer: the admin's choice, or the one Radarr has. null when there's none, or nobody knows one. */
export function movieTrailer(tmdbId, known) {
  const mine = pickOf('movie', tmdbId);
  if (mine) return mine === 'none' ? null : mine;
  return /^[\w-]{6,20}$/.test(known || '') ? known : null;
}
