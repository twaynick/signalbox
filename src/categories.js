// Categories: genres, plus kinds of movies people look for that aren't genres, like Christmas.
//   Genres come from Radarr and Sonarr. They name the same thing differently, so those are put together.
//   The others go by TMDB's keywords. Radarr passes a movie's on. Sonarr has none for shows, so those come from
//   Seerr or TMDB itself (with the optional key), read in the background. A title without keywords goes by its own words.

import * as library from './library.js';
import * as seerr from './services/seerr.js';
import { svc } from './services/catalog.js';
import { tmdb } from './trailers.js';
import { num } from './util.js';

/* genres: what Radarr (TMDB) and Sonarr (TheTVDB) call it. words: what to look for in the keywords.
 * said: names people type in Search. months: when it comes first in the list. */
const NAMED = [
  { id: 'christmas', title: 'Christmas', words: /\b(christmas|xmas|santa claus|father christmas)\b/, said: ['xmas', 'holiday', 'holidays', 'santa'], months: [11, 12] },
  { id: 'halloween', title: 'Halloween', words: /\bhalloween\b/, months: [10] },
  { id: 'superhero', title: 'Superhero', words: /\bsuper-?\s?(hero(es)?|heroine|villains?)\b/, said: ['superheroes', 'comic book'] },
  { id: 'true-story', title: 'True stories', words: /\bbased on (a )?(true|real) (story|stories|events?)\b|\bbiography\b|\bbiopic\b/, said: ['true story', 'based on a true story', 'biography', 'biopic'] },
  { id: 'time-travel', title: 'Time travel', words: /\btime (travel(l?er|l?ing)?|loop|machine)\b/ },
  { id: 'space', title: 'Space', words: /\b(outer space|space (travel|mission|opera|station|exploration|colony|battle|war)|spacecraft|spaceships?|astronauts?|alien planet)\b/, said: ['outer space', 'astronauts'] },
  { id: 'zombies', title: 'Zombies', words: /\bzombies?\b/ },
  { id: 'vampires', title: 'Vampires', words: /\bvampires?\b/ },
  { id: 'heist', title: 'Heists', words: /\b(heist|bank robbery|bank robbers?)\b/, said: ['heist'] },
  { id: 'spies', title: 'Spies', words: /\b(spy|spies|espionage|secret agents?)\b/, said: ['spy', 'secret agent'] },
  { id: 'romcom', title: 'Romantic comedies', words: /\b(romantic comedy|rom-?com)\b/, both: ['romance', 'comedy'], said: ['romcom', 'rom com', 'romantic comedy'] },
  { id: 'coming-of-age', title: 'Coming of age', words: /\bcoming[- ]of[- ]age\b/ },
  { id: 'post-apocalyptic', title: 'Post-apocalyptic', words: /\bpost[- ]apocalyptic\b|\bdystopian?\b/, said: ['apocalypse', 'dystopia', 'dystopian'] },
  { id: 'dinosaurs', title: 'Dinosaurs', words: /\bdinosaurs?\b/ },
  { id: 'stand-up', title: 'Stand-up comedy', words: /\bstand-?\s?up comed(y|ian)\b/, said: ['standup', 'stand up'] },
  { id: 'martial-arts', title: 'Martial arts', genres: ['martial arts'], words: /\b(martial arts|kung fu|karate)\b/, said: ['kung fu', 'karate'] },
  { id: 'musicals', title: 'Musicals', genres: ['musical'], words: /\bmusical\b/ },
  { id: 'sports', title: 'Sports', genres: ['sport', 'sports'], words: /\b(sports?|football|soccer|baseball|basketball|ice hockey|boxing|boxer)\b/ },
  { id: 'anime', title: 'Anime', genres: ['anime'], words: /\banime\b/ },
  { id: 'science-fiction', title: 'Science fiction', genres: ['science fiction', 'sci-fi', 'science-fiction'], said: ['sci-fi', 'scifi', 'sci fi'] },
  { id: 'thriller', title: 'Thriller', genres: ['thriller', 'suspense'], said: ['suspense'] },
  { id: 'kids', title: 'Kids', genres: ['children', 'kids'], said: ['children'] },
  { id: 'war', title: 'War', genres: ['war'] },
  { id: 'animation', title: 'Animation', genres: ['animation'], said: ['cartoon', 'cartoons', 'animated'] },
  { id: 'documentary', title: 'Documentary', genres: ['documentary'], said: ['documentaries'] },
];
// TMDB's names for shows put two in one
const SPLIT = { 'sci-fi & fantasy': ['science fiction', 'fantasy'], 'action & adventure': ['action', 'adventure'], 'war & politics': ['war', 'politics'] };
// How something was made, not what it's about
const SKIP = new Set(['tv movie', 'mini-series', 'miniseries', 'awards show', 'indie', 'short']);

const BY_GENRE = new Map(NAMED.flatMap((c) => (c.genres || []).map((g) => [g, c])));
const slug = (g) => g.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const nameOf = (g) => g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();

/** The categories a genre stands for: usually one, none for the ones left out */
function ofGenre(raw) {
  const g = String(raw || '').trim().toLowerCase();
  return (SPLIT[g] || [g]).filter((x) => x && !SKIP.has(x)).map((x) => BY_GENRE.get(x) || { id: slug(x), title: nameOf(x) }).filter((c) => c.id);
}

/* ---------- Keywords for shows, and for movies when Radarr is too old to pass them on ---------- */

const WEEK = 7 * 86400e3;
const read = new Map(); // "show:136315" -> { at, words }
let reading = null;
let pauseTill = 0;
export const forget = () => { read.clear(); pauseTill = 0; };

const ask = async (kind, tmdbId) => {
  if (svc('seerr')) {
    try { return await seerr.keywords(kind, tmdbId); } catch (err) { if (!tmdb.ready()) throw err; }
  }
  return tmdb.keywords(kind, tmdbId);
};
const keyOf = (kind, x) => `${kind}:${x.tmdbId}`;

async function readAll(want) {
  for (let i = 0; i < want.length; i += 4) {
    const got = await Promise.all(want.slice(i, i + 4).map(async ([kind, x]) => {
      let words = [];
      try { words = await ask(kind, x.tmdbId); } catch (err) { if (!/answered 404/.test(err.message)) return false; }
      read.set(keyOf(kind, x), { at: Date.now(), words });
      changed++;
      return true;
    }));
    if (!got.some(Boolean)) { pauseTill = Date.now() + 5 * 60e3; return; } // it isn't answering: again in a while
  }
}
/** Starts reading what isn't known yet, and waits for it up to `wait` ms. A big library's first read goes on after that. */
async function ready(ms, ss, wait) {
  if (!reading && (svc('seerr') || tmdb.ready()) && Date.now() > pauseTill) {
    const old = (kind, x) => { const r = read.get(keyOf(kind, x)); return !r || r.at < Date.now() - WEEK; };
    const want = [
      ...ss.filter((s) => s.tmdbId && old('show', s)).map((s) => ['show', s]),
      ...ms.filter((m) => !(m.keywords && m.keywords.length) && m.tmdbId && old('movie', m)).map((m) => ['movie', m]),
    ];
    if (want.length) reading = readAll(want).catch(() => {}).finally(() => { reading = null; });
  }
  if (reading) await Promise.race([reading, new Promise((r) => { setTimeout(r, wait).unref?.(); })]);
}

/** Reads them ahead, a minute after start and then twice a day, so Christmas is complete the first time someone looks */
let aheadTimer = null;
export function startAhead(delay = 60000) {
  clearTimeout(aheadTimer);
  aheadTimer = setTimeout(async () => {
    startAhead(12 * 3600e3);
    try {
      const [ms, ss] = await Promise.all([svc('radarr') ? library.allMovies() : [], svc('sonarr') ? library.allShows() : []]);
      await ready(ms.filter((m) => m.hasFile), ss.filter((s) => s.episodesOnDisk > 0), 0);
    } catch { /* not reachable: when someone looks */ }
  }, delay);
  aheadTimer.unref?.();
}

/* ---------- Which categories a title is in ---------- */

let changed = 0; // counts keywords coming in, so a title is looked at again
const seen = new WeakMap(); // the library's lists are kept a minute, and so is this
/** Every category of one title from the library's lists: [{ id, title }] */
export function of(kind, x) {
  const hit = seen.get(x);
  if (hit && hit.changed === changed) return hit.list;
  const known = (x.keywords && x.keywords.length ? x.keywords : (read.get(keyOf(kind, x)) || {}).words) || [];
  // The description only counts when there's nothing better: "just before Christmas" doesn't make it a Christmas movie
  const text = [x.title, ...(known.length ? known : [x.overview])].join(' | ').toLowerCase();
  const out = new Map(x.allGenres.flatMap(ofGenre).map((c) => [c.id, c]));
  for (const c of NAMED) {
    if (out.has(c.id) || !c.words) continue;
    if (c.words.test(text) || (c.both && c.both.every((g) => out.has(g)))) out.set(c.id, c);
  }
  const list = [...out.values()].map((c) => ({ id: c.id, title: c.title }));
  seen.set(x, { changed, list });
  return list;
}
export const has = (kind, x, id) => of(kind, x).some((c) => c.id === id);
/** For a title's own page: its genres as Radarr or Sonarr name them, then the rest */
export const links = (kind, x) => {
  const mine = x.genres.map((g) => ({ g, c: ofGenre(g) })).filter(({ c }) => c.length).map(({ g, c }) => ({ id: c[0].id, title: g }));
  const byWords = of(kind, x).filter((c) => (NAMED.find((n) => n.id === c.id) || {}).words && !mine.some((m) => m.id === c.id));
  return [...mine, ...byWords];
};

/* ---------- The list ---------- */

/** Every category with something to watch for this person, A to Z, with the time of year's first */
export async function list(user, { only = '', wait = 2500, now = new Date() } = {}) {
  const pick = async (service, get, kind) => (only && only !== kind) || !svc(service) ? [] : (await get()).filter((x) => library.ratingOk(user, x.rating));
  const [ms, ss] = await Promise.all([
    pick('radarr', library.allMovies, 'movies').then((l) => l.filter((m) => m.hasFile)),
    pick('sonarr', library.allShows, 'shows').then((l) => l.filter((s) => s.episodesOnDisk > 0)),
  ]);
  await ready(ms, ss, wait);
  const by = new Map();
  const put = (kind, x) => {
    for (const c of of(kind, x)) {
      if (!by.has(c.id)) by.set(c.id, { ...c, all: [], movies: 0, shows: 0 });
      const b = by.get(c.id);
      b.all.push(x);
      b[kind === 'movie' ? 'movies' : 'shows']++;
    }
  };
  ms.forEach((m) => put('movie', m));
  ss.forEach((s) => put('show', s));
  const month = now.getMonth() + 1;
  const first = (id) => ((NAMED.find((c) => c.id === id) || {}).months || []).includes(month);
  const items = [...by.values()].map(({ all, ...c }) => {
    const posters = [...all].sort((a, b) => num(b.added) - num(a.added)).map((x) => x.poster).filter(Boolean);
    return { kind: 'category', ...c, count: all.length, poster: posters[0] || null, posters: posters.length >= 4 ? posters.slice(0, 4) : posters.slice(0, 1) };
  }).sort((a, b) => first(b.id) - first(a.id) || a.title.localeCompare(b.title));
  return { configured: !!(svc('radarr') || svc('sonarr')), items, loading: !!reading };
}

const plain = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Categories someone may mean by what they typed: "christmas movies", "sci-fi", "horr" */
export async function find(user, term) {
  const t = plain(plain(term).replace(/\s(movies?|films?|shows?|series|tv shows?)$/, ''));
  if (t.length < 3) return [];
  const { items } = await list(user, { wait: 300 });
  return items.filter((c) => [c.title, ...((NAMED.find((n) => n.id === c.id) || {}).said || [])]
    .some((name) => { const n = plain(name); return n.startsWith(t) || n.split(' ').some((w) => w.startsWith(t)); }));
}
