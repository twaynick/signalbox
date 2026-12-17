// The Plex watchlist of the account whose token is saved for Plex (usually the server owner),
// read straight from Plex's discover service. Everyone else's watchlist comes through Pulsarr,
// which already follows every Plex friend. Same calls Pulsarr makes; checked 2026-12.

import { svc } from './catalog.js';
import { cached, isInt, request, UpstreamError } from '../util.js';

// Tests point this at a pretend server; nobody else needs to change it.
const BASE = () => (process.env.SB_PLEX_DISCOVER || 'https://discover.provider.plex.tv').replace(/\/+$/, '');

function call(path, opts = {}) {
  const s = svc('plex');
  if (!s) throw new UpstreamError('Plex isn\'t connected', 400);
  return request(`${BASE()}${path}`, { timeout: 8000, ...opts, service: 'Plex watchlist', headers: { 'X-Plex-Token': s.key || '' } });
}

const guidIds = (list) => {
  const out = {};
  for (const g of list || []) {
    const m = /^(tmdb|tvdb|imdb):\/\/(.+)$/i.exec(String(g && g.id));
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'imdb') out.imdb = m[2];
    else if (isInt(m[2])) out[k] = Number(m[2]);
  }
  return out;
};

/** TMDB/TVDB ids for one watchlist entry; they never change, so keep them a day. */
const guidsOf = cached(24 * 3600e3, async (ratingKey) => {
  if (!/^[a-f0-9]{8,40}$/i.test(ratingKey)) return {};
  const d = await call(`/library/metadata/${ratingKey}`).catch(() => null);
  const m = d && d.MediaContainer && (d.MediaContainer.Metadata || [])[0];
  return m ? guidIds(m.Guid) : {};
});

export const clearCaches = () => watchlist.clear();

/** Up to 100 entries, newest first. */
export const watchlist = cached(5 * 60000, async () => {
  const d = await call('/library/sections/watchlist/all?includeGuids=1&X-Plex-Container-Start=0&X-Plex-Container-Size=100');
  const list = ((d && d.MediaContainer && d.MediaContainer.Metadata) || []).filter((m) => m.type === 'movie' || m.type === 'show');
  const out = [];
  for (let i = 0; i < list.length; i += 5) {
    out.push(...await Promise.all(list.slice(i, i + 5).map(async (m) => {
      const key = String(m.ratingKey || String(m.key || '').replace('/library/metadata/', '').replace('/children', ''));
      let ids = guidIds(m.Guid);
      if (!ids.tmdb && !ids.tvdb && !ids.imdb) ids = await guidsOf(key);
      return {
        source: 'plex', sourceId: key, type: m.type === 'show' ? 'show' : 'movie', title: String(m.title || '').slice(0, 200), year: Number(m.year) || null,
        ids, status: 'approved', createdAt: (Number(m.watchlistedAt || m.addedAt) || 0) * 1000,
      };
    })));
  }
  return out;
});
