// Watch progress in Plex and Jellyfin: what one person has watched or started there, and writing it back.
// Both servers answer in the same shape, so src/watchsync.js doesn't care which one it's talking to:
//   { ref, type, ids, title, year, season, number, numberEnd, pos, dur, done, at }   (seconds; `at` in ms)
// For an episode, ids/title/year are the show's.
//
// Plex: a key only sees its own account's progress, so each person needs theirs (src/plexlink.js). Jellyfin: an API key can read and write anyone's.
// Checked 2026-12 against Jellyfin's source (UserItems / UserPlayedItems, 10.9 and up, with the older
// addresses as a fallback) and against how WatchState and python-plexapi talk to Plex.

import { plexCall, jfCall } from './media.js';
import { svc } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';

const MAX = 10000; // watched titles read per library
const PAGE = 200;
const LONG = 6 * 3600e3;
const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const low = (s) => String(s || '').trim().toLowerCase();
const int = (v) => (/^\d{1,10}$/.test(String(v || '')) ? Number(v) : undefined);

/** Do these two describe the same title? By id when both have one, else by the exact title and year. */
export function same(a, b) {
  const x = a.ids || {};
  const y = b.ids || {};
  let shared = false;
  for (const k of ['tmdb', 'tvdb', 'imdb']) {
    if (!x[k] || !y[k]) continue;
    if (String(x[k]) === String(y[k])) return true;
    shared = true;
  }
  return !shared && !!a.title && low(a.title) === low(b.title) && !!a.year && a.year === b.year;
}

/** Reads pages, newest first, until the titles are older than `since` or were never watched.
 *  If a server ignores the sort, it reads on to the end instead of stopping early. */
async function pages(page, since) {
  const out = [];
  let ordered = true;
  let prev = Infinity;
  for (let start = 0; start < MAX * 5 && out.length < MAX; start += PAGE) {
    const list = await page(start);
    for (const it of list) {
      if (it.at > prev) ordered = false;
      prev = it.at;
      if (it.at >= since && (it.done || it.pos > 0)) out.push(it);
    }
    if (list.length < PAGE) break;
    if (ordered && prev < Math.max(since, 1)) break; // 1 = watched, but the server doesn't say when
  }
  return out;
}

/* ---------- Plex ---------- */

// `key`: that person's own key to this server (Connect Plex), or null for the saved token
const plexAs = (key, path, opts) => plexCall(path, key ? { url: svc('plex').url, key } : null, opts);

const plexList = (d) => (d && d.MediaContainer && d.MediaContainer.Metadata) || [];
const LEAN = 'excludeElements=Media,Director,Writer,Role,Genre,Country,Collection&excludeFields=summary,tagline';
const plexIds = (m) => {
  const out = {};
  // "Guid" on current agents; the single "guid" on the old ones names TheTVDB, TMDB or IMDb itself
  for (const g of [...(m.Guid || []).map((x) => x && x.id), m.guid]) {
    const s = String(g || '');
    const hit = /^(?:com\.plexapp\.agents\.)?(tmdb|themoviedb|tvdb|thetvdb|imdb):\/\/([a-z0-9]+)/i.exec(s);
    if (!hit) continue;
    const k = /tvdb/i.test(hit[1]) ? 'tvdb' : /imdb/i.test(hit[1]) ? 'imdb' : 'tmdb';
    const v = k === 'imdb' ? hit[2] : int(hit[2]);
    if (v && !out[k]) out[k] = v;
  }
  return out;
};
const plexState = (m) => {
  const pos = num(m.viewOffset) / 1000;
  const done = !pos && num(m.viewCount) > 0;
  return { ref: String(m.ratingKey), pos, dur: num(m.duration) / 1000, done, at: num(m.lastViewedAt) * 1000 || (done || pos ? 1 : 0) };
};

const plexSections = remember(10 * 60000, async (key) => ((((await plexAs(key, '/library/sections')) || {}).MediaContainer || {}).Directory || [])
  .filter((s) => (s.type === 'movie' || s.type === 'show') && /^\d+$/.test(String(s.key))).map((s) => ({ key: String(s.key), type: s.type })));

/** Every movie (type 1) or show (type 2) with its ids: { ref, ids, title, year } */
const plexTitles = remember(LONG, async (key, type) => {
  const out = [];
  for (const s of (await plexSections(key)).filter((x) => x.type === (type === 1 ? 'movie' : 'show'))) {
    for (let start = 0; start < 50000; start += 500) {
      const list = plexList(await plexAs(key, `/library/sections/${s.key}/all?type=${type}&includeGuids=1&${LEAN}&X-Plex-Container-Start=${start}&X-Plex-Container-Size=500`, { timeout: 30000 }));
      out.push(...list.map((m) => ({ ref: String(m.ratingKey), ids: plexIds(m), title: String(m.title || ''), year: num(m.year) || null })));
      if (list.length < 500) break;
    }
  }
  return out;
});
const plexLeaves = remember(5 * 60000, async (key, show) => plexList(await plexAs(key, `/library/metadata/${show}/allLeaves?${LEAN}`, { timeout: 20000 }))
  .map((m) => ({ ref: String(m.ratingKey), season: num(m.parentIndex), number: num(m.index) })));

const plex = {
  async read(key, since) {
    const raw = new Map();
    const keep = (m) => { if (m.type === 'movie' || m.type === 'episode') raw.set(String(m.ratingKey), m); };
    const found = [];
    for (const s of await plexSections(key)) {
      const movie = s.type === 'movie';
      found.push(...await pages(async (start) => {
        const list = plexList(await plexAs(key, `/library/sections/${s.key}/all?type=${movie ? 1 : 4}&includeGuids=1&sort=${movie ? '' : 'episode.'}lastViewedAt:desc&${LEAN}&X-Plex-Container-Start=${start}&X-Plex-Container-Size=${PAGE}`, { timeout: 30000 }));
        list.forEach(keep);
        return list.map(plexState);
      }, since));
    }
    // Things half-watched, even if Plex didn't date them
    for (const m of plexList(await plexAs(key, '/library/onDeck?includeGuids=1').catch(() => null))) {
      const st = plexState(m);
      if (st.pos > 0 && !found.some((x) => x.ref === st.ref)) { keep(m); found.push(st); }
    }
    let shows = null;
    const out = [];
    for (const st of found) {
      const m = raw.get(st.ref);
      if (!m) continue;
      if (m.type === 'movie') { out.push({ ...st, type: 'movie', ids: plexIds(m), title: String(m.title || ''), year: num(m.year) || null }); continue; }
      const showRef = String(m.grandparentRatingKey || '');
      if (!shows) shows = new Map((await plexTitles(key, 2)).map((x) => [x.ref, x]));
      if (!shows.has(showRef)) { // a show added since the list was made
        plexTitles.clear();
        shows = new Map((await plexTitles(key, 2)).map((x) => [x.ref, x]));
        if (!shows.has(showRef)) shows.set(showRef, { ids: {}, title: '', year: null });
      }
      const s = shows.get(showRef);
      out.push({ ...st, type: 'episode', ids: s.ids, title: s.title, year: s.year, season: num(m.parentIndex), number: num(m.index) });
    }
    return out;
  },

  async recheck(key, refs) {
    const out = new Map();
    for (let i = 0; i < refs.length; i += 50) {
      const list = plexList(await plexAs(key, `/library/metadata/${refs.slice(i, i + 50).join(',')}`, { timeout: 20000 })
        .catch((err) => { if (err.status === 404) return null; throw err; }));
      for (const m of list) out.set(String(m.ratingKey), plexState(m));
    }
    return out;
  },

  async find(key, t) {
    const hit = (await plexTitles(key, t.type === 'movie' ? 1 : 2)).find((x) => same(x, t));
    if (!hit || t.type === 'movie') return hit ? hit.ref : null;
    const e = (await plexLeaves(key, hit.ref)).find((x) => x.season === t.season && x.number === t.number);
    return e ? e.ref : null;
  },

  async write(key, ref, p) {
    const id = 'identifier=com.plexapp.plugins.library';
    if (!p || p.done) return void await plexAs(key, `/:/${p ? 'scrobble' : 'unscrobble'}?${id}&key=${ref}`, { raw: true }).then(okay('Plex'));
    // Plex ignores this without the length and a client name
    const q = new URLSearchParams({ ratingKey: ref, key: `/library/metadata/${ref}`, identifier: 'com.plexapp.plugins.library', state: 'stopped',
      time: String(Math.round(p.pos * 1000)), duration: String(Math.round(p.dur * 1000)), 'X-Plex-Client-Identifier': 'signalbox', 'X-Plex-Product': 'SignalBox', 'X-Plex-Device-Name': 'SignalBox' });
    await plexAs(key, `/:/timeline?${q}`, { method: 'POST', raw: true }).then(okay('Plex'));
  },
};

/** These calls answer with nothing, or something that isn't JSON: only the status matters. */
const okay = (name) => async (res) => {
  await res.arrayBuffer().catch(() => {});
  if (!res.ok) throw new UpstreamError(`${name} answered ${res.status}`, res.status === 404 ? 404 : 502);
};

/* ---------- Jellyfin ---------- */

const jfItems = async (q) => {
  const d = await jfCall(`/Items?${new URLSearchParams({ Recursive: 'true', EnableUserData: 'true', EnableImages: 'false', EnableTotalRecordCount: 'false', ...q })}`, null, { timeout: 30000 });
  return (d && d.Items) || [];
};
const jfIds = (i) => {
  const p = Object.fromEntries(Object.entries(i.ProviderIds || {}).map(([k, v]) => [k.toLowerCase(), v]));
  return { tmdb: int(p.tmdb), tvdb: int(p.tvdb), imdb: p.imdb || undefined };
};
const jfState = (i) => {
  const u = i.UserData || {};
  const pos = num(u.PlaybackPositionTicks) / 1e7;
  const done = !pos && !!u.Played;
  // Marking something played in Jellyfin can leave it without a date
  return { ref: String(i.Id), pos, dur: num(i.RunTimeTicks) / 1e7, done, at: Date.parse(u.LastPlayedDate) || (done || pos ? 1 : 0) };
};
const jfTitles = remember(LONG, async (userId, kind) => (await jfItems({ userId, IncludeItemTypes: kind, Fields: 'ProviderIds', EnableUserData: 'false' }))
  .map((i) => ({ ref: String(i.Id), ids: jfIds(i), title: String(i.Name || ''), year: num(i.ProductionYear) || null })));
const jfEpisodes = remember(5 * 60000, async (userId, series) => (((await jfCall(`/Shows/${series}/Episodes?${new URLSearchParams({ userId, EnableImages: 'false' })}`, null, { timeout: 20000 })) || {}).Items || [])
  .map((e) => ({ ref: String(e.Id), season: num(e.ParentIndexNumber), number: num(e.IndexNumber), numberEnd: num(e.IndexNumberEnd) || num(e.IndexNumber) })));

const jellyfin = {
  async read(userId, since) {
    const raw = new Map();
    const q = { userId, IncludeItemTypes: 'Movie,Episode', Fields: 'ProviderIds', SortBy: 'DatePlayed', SortOrder: 'Descending' };
    const page = (Filters) => async (start) => {
      const list = await jfItems({ ...q, Filters, StartIndex: String(start), Limit: String(PAGE) });
      list.forEach((i) => raw.set(String(i.Id), i));
      return list.map(jfState);
    };
    const found = new Map();
    for (const st of [...await pages(page('IsPlayed'), since), ...await pages(page('IsResumable'), since)]) found.set(st.ref, st);
    let shows = null;
    const out = [];
    for (const st of found.values()) {
      const i = raw.get(st.ref);
      if (i.Type === 'Movie') { out.push({ ...st, type: 'movie', ids: jfIds(i), title: String(i.Name || ''), year: num(i.ProductionYear) || null }); continue; }
      if (i.Type !== 'Episode' || i.IndexNumber == null) continue;
      if (!shows) shows = new Map((await jfTitles(userId, 'Series')).map((x) => [x.ref, x]));
      if (!shows.has(String(i.SeriesId))) {
        jfTitles.clear();
        shows = new Map((await jfTitles(userId, 'Series')).map((x) => [x.ref, x]));
        if (!shows.has(String(i.SeriesId))) shows.set(String(i.SeriesId), { ids: {}, title: '', year: null });
      }
      const s = shows.get(String(i.SeriesId));
      out.push({ ...st, type: 'episode', ids: s.ids, title: s.title, year: s.year, season: num(i.ParentIndexNumber), number: num(i.IndexNumber), numberEnd: num(i.IndexNumberEnd) || undefined });
    }
    return out;
  },

  async recheck(userId, refs) {
    const out = new Map();
    for (let i = 0; i < refs.length; i += 50) for (const it of await jfItems({ userId, Ids: refs.slice(i, i + 50).join(',') })) out.set(String(it.Id), jfState(it));
    return out;
  },

  async find(userId, t) {
    const hit = (await jfTitles(userId, t.type === 'movie' ? 'Movie' : 'Series')).find((x) => same(x, t));
    if (!hit || t.type === 'movie') return hit ? hit.ref : null;
    const e = (await jfEpisodes(userId, hit.ref)).find((x) => x.season === t.season && t.number >= x.number && t.number <= x.numberEnd);
    return e ? e.ref : null;
  },

  async write(userId, ref, p) {
    const call = async (now, before, opts) => {
      let res = await jfCall(now, null, { ...opts, raw: true });
      if (res.status === 404 || res.status === 405) { await res.arrayBuffer().catch(() => {}); res = await jfCall(before, null, { ...opts, raw: true }); } // before 10.9
      return okay('Jellyfin')(res);
    };
    if (!p || p.done) {
      const date = p ? `datePlayed=${encodeURIComponent(new Date(p.at).toISOString())}` : '';
      return call(`/UserPlayedItems/${ref}?userId=${userId}&${date}`, `/Users/${userId}/PlayedItems/${ref}?${date}`, { method: p ? 'POST' : 'DELETE' });
    }
    return call(`/UserItems/${ref}/UserData?userId=${userId}`, `/Users/${userId}/Items/${ref}/UserData`,
      { method: 'POST', body: { PlaybackPositionTicks: Math.round(p.pos * 1e7), LastPlayedDate: new Date(p.at).toISOString(), Played: false } });
  },
};

/** Plex's number for a show, or null */
export async function plexShow(show) {
  const hit = (await plexTitles(null, 2)).find((x) => same(x, show));
  return hit && /^\d+$/.test(hit.ref) ? hit.ref : null;
}

export const SERVERS = { plex, jellyfin };

/* ---------- What was watched when, for the year in review (src/history.js) ----------
   One entry per viewing: { type, ids, title, year, season, number, at, dur, ref }, `at` in ms. */

/** Everyone Plex has seen: { id, name }. The owner of the server is always number 1. */
export const plexAccounts = remember(10 * 60000, async () => ((((await plexCall('/accounts', null, { timeout: 8000 })) || {}).MediaContainer || {}).Account || [])
  .map((a) => ({ id: num(a.id), name: String(a.name || '') })).filter((a) => a.id > 0));

/** What Plex and Tautulli call a title, turned into its ids. rows: [{ type, ref, show, title, season, number, … }] */
export async function plexDetails(rows) {
  const [movies, shows] = await Promise.all([1, 2].map(async (t) => new Map((rows.some((r) => (r.type === 'movie') === (t === 1)) ? await plexTitles(null, t) : []).map((x) => [x.ref, x]))));
  const refs = [...new Set(rows.map((r) => r.ref))].filter((r) => /^\d+$/.test(r));
  const durs = new Map();
  for (let i = 0; i < refs.length; i += 100) {
    const list = plexList(await plexCall(`/library/metadata/${refs.slice(i, i + 100).join(',')}?${LEAN}`, null, { timeout: 20000 }).catch((err) => { if (err.status === 404) return null; throw err; }));
    for (const m of list) durs.set(String(m.ratingKey), num(m.duration) / 1000);
  }
  return rows.map(({ show, ...r }) => {
    const t = r.type === 'movie' ? movies.get(r.ref) : shows.get(show); // not there any more: only the name is left
    return { ...r, ids: t ? t.ids : {}, title: (t && t.title) || r.title, year: (t && t.year) || r.year || null, dur: durs.get(r.ref) || 0 };
  });
}

/** One account's own watch history. It holds the moment each title counted as watched, not how long that took. */
export async function plexHistory(account, from, to) {
  const rows = [];
  for (let start = 0; start < 50000; start += 1000) {
    const list = plexList(await plexCall(`/status/sessions/history/all?accountID=${account}&viewedAt%3E=${Math.floor(from / 1000)}&viewedAt%3C=${Math.ceil(to / 1000)}&sort=viewedAt:desc&X-Plex-Container-Start=${start}&X-Plex-Container-Size=1000`, null, { timeout: 30000 }));
    for (const m of list) {
      const at = num(m.viewedAt) * 1000;
      if (num(m.accountID) !== account || at < from || at >= to || (m.type !== 'movie' && m.type !== 'episode')) continue; // never anyone else's
      const last = (k) => String(k || '').split('/').pop();
      rows.push({ type: m.type, ref: String(m.ratingKey || last(m.key)), show: String(m.grandparentRatingKey || last(m.grandparentKey)), title: String((m.type === 'movie' ? m.title : m.grandparentTitle) || ''),
        year: m.type === 'movie' ? num(String(m.originallyAvailableAt || '').slice(0, 4)) || null : null, season: num(m.parentIndex), number: num(m.index), at });
    }
    if (list.length < 1000) break;
  }
  return plexDetails(rows);
}

/** Jellystat names things by their Jellyfin id */
export async function jellyfinDetails(userId, rows) {
  const [movies, shows] = await Promise.all(['Movie', 'Series'].map(async (k) => new Map((await jfTitles(userId, k)).map((x) => [x.ref, x]))));
  return rows.map((r) => { const t = (r.type === 'movie' ? movies : shows).get(r.ref); return { ...r, ids: t ? t.ids : {}, title: (t && t.title) || r.title, year: t ? t.year : null }; });
}
