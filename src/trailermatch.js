// Is this YouTube video really a trailer for this show? Trailarr takes the first search result of the right length,
// so "Body Cam" can get the trailer of the 2020 movie, and a fan's concept trailer can pass for the real one. The rules
// here would rather find nothing: the show's whole name has to be in the title, and it has to come from the channel
// that airs it. Pure functions, no lookups.

const SEP = '|';
const YEAR = /^(19|20)\d\d$/;

/** Lower case words, without accents and apostrophes; punctuation that splits a title up becomes "|" */
export function words(s) {
  return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’‘`´]/g, '').replace(/&/g, ' and ').replace(/\+/g, ' plus ')
    .replace(/\s[-–—]\s|[|:–—•·!?()[\]{}"“”/,;]/g, ` ${SEP} `)
    .replace(/[^\p{L}\p{N}|]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
}
const plain = (s) => words(s).filter((w) => w !== SEP);
/** Sonarr tells shows with one name apart as "Body Cam (2018)" and "The Office (US)" */
const nameOf = (title) => plain(String(title || '').replace(/\s*\((?:(?:19|20)\d\d|[A-Z]{2,3})\)\s*$/, ''));

// What a network calls itself on YouTube, when that isn't its name in Sonarr
const ALIAS = {
  hbo: ['hbo'], 'hbo max': ['hbo'], max: ['hbo', 'max'], id: ['investigation discovery'], 'disney plus': ['disney'], 'apple tv plus': ['apple tv'], 'apple tv': ['apple tv'],
  'amazon prime video': ['prime video'], 'prime video': ['prime video'], amazon: ['prime video'], 'paramount plus': ['paramount plus'], 'paramount plus with showtime': ['paramount plus', 'showtime'],
  'the cw': ['the cw', 'cw'], 'bbc one': ['bbc'], 'bbc two': ['bbc'], 'bbc three': ['bbc'], 'bbc four': ['bbc'], 'bbc iplayer': ['bbc'], itv1: ['itv'], itvx: ['itv'],
  'usa network': ['usa network'], 'fx networks': ['fx'], fxx: ['fx', 'fxx'], 'national geographic': ['national geographic', 'nat geo'], 'discovery channel': ['discovery'],
  'history channel': ['history'], 'a and e': ['a and e'], 'starz': ['starz'], 'syfy': ['syfy'], 'sky atlantic': ['sky'], 'sky max': ['sky'], 'youtube': [], 'youtube premium': [],
};
const networkNames = (network) => { const n = plain(network).join(' '); return !n ? [] : ALIAS[n] || [n]; };
const has = (list, phrase) => ` ${list.join(' ')} `.includes(` ${phrase} `);

const KIND = [['trailer', 4], ['teaser', 3], ['first look', 2], ['sneak peek', 1], ['promo', 1], ['preview', 1]];
// Things that share a show's name but aren't its trailer
const BAD = /\b(reactions?|reacts?|reacting|reviews?|fan ?made|fan|concept|parody|spoof|breakdown|explained|recap|theory|easter eggs?|behind the scenes|making of|interviews?|bloopers|blooper|outtakes|gameplay|video ?game|game trailer|soundtrack|ost|score|theme song|opening credits|intro|deleted scenes?|full episodes?|movies?|films?|unofficial|leaked|ai generated|honest trailer|side by side|comparison|podcast|react)\b/;
const BAD_CHANNEL = /\b(fans?|concept|unofficial|reacts?|reactions?|parody)\b/;
// What may stand next to the show's name in a title without making it another show ("Body Cam Cops", "Fear the Walking Dead")
const FILLER = new Set(['official', 'trailer', 'trailers', 'teaser', 'promo', 'preview', 'first', 'look', 'sneak', 'peek', 'season', 'seasons', 'series', 'part', 'volume', 'final', 'new', 'tv', 'show', 'original', 'hd', '4k', 'uhd', 'on', 'from', 'returns', 'premieres', 'premiere', 'coming', 'date', 'announcement', 'watch', 'for', 'limited', 'main', 'extended', 's', 'one', 'only', 'streaming', 'now']);
const BEFORE = new Set(['on', 'for', 'watch', 'original', 'series', 'trailer', 'teaser', 'look', 'peek', 'promo', 'presents', 'marvels', 'official']);

/** Where the show's name stands in a title: 2 = by itself, 1 = with a subtitle ("… and the Philosopher's Stone"), 0 = not there */
function nameIn(title, show, nets) {
  const name = nameOf(show);
  if (!name.length) return 0;
  const list = words(title);
  const netWords = new Set(nets.flatMap((n) => n.split(' ')));
  const fine = (w) => FILLER.has(w) || YEAR.test(w) || /^(s|ep?)?\d{1,3}$/.test(w) || netWords.has(w);
  let best = 0;
  for (let i = 0; i < list.length; i++) {
    let j = i;
    let n = 0;
    while (j < list.length && n < name.length && (list[j] === name[n] || (n > 0 && list[j] === SEP))) { if (list[j] !== SEP) n++; j++; }
    if (n < name.length) continue;
    const before = list[i - 1];
    if (before && before !== SEP && !BEFORE.has(before) && !netWords.has(before)) continue;
    // A name of one word turns up in ordinary sentences ("coming to You"), so nothing but a separator goes before it
    if (name.length === 1 && before && before !== SEP && !netWords.has(before)) continue;
    let k = j;
    // After a colon or dash comes a subtitle or a spin-off ("CSI: Miami"); after a real | comes something else about the video
    if (list[k] === SEP) k++;
    const rest = [];
    while (k < list.length && list[k] !== SEP) rest.push(list[k++]);
    if (rest.every(fine)) { best = 2; break; }
    const piped = new RegExp(`${name.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).join('[^|]*')}[^|:–—-]*\\|`, 'iu').test(String(title).normalize('NFKD').replace(/[\u0300-\u036f'’‘]/g, ''));
    if (list[j] === SEP && piped) { best = 2; break; }
    if (list[j] === 'and' && name.length > 1) best = 1;
  }
  return best;
}

/** The season a title talks about: 0 = none */
export function seasonOf(title) {
  const t = plain(title).join(' ');
  const m = /\b(?:season|series) (\d{1,2})\b|\bs(\d{1,2})\b/.exec(t);
  if (m) return Number(m[1] || m[2]);
  return /\bfinal season\b/.test(t) ? 99 : 0;
}
const isBad = (title, show) => BAD.test(` ${plain(title).join(' ')} `.replace(` ${nameOf(show).join(' ')} `, ' '));

/** How well a YouTube video fits a show; 0 = it doesn't, or nothing says it does.
 *  video: { title, channel, verified, seconds }, show: { title, year, network } */
export function fits(video, show) {
  const title = String(video.title || '');
  const t = plain(title);
  if (isBad(title, show.title)) return 0;
  if (video.seconds != null && (video.seconds < 15 || video.seconds > 330)) return 0;
  const channel = plain(video.channel);
  if (BAD_CHANNEL.test(channel.join(' '))) return 0;
  const kind = KIND.find(([w]) => has(t, w));
  if (!kind) return 0;
  const nets = networkNames(show.network);
  const name = nameIn(title, show.title, nets);
  if (!name) return 0;
  // An older year is something else with that name, a movie most of the time
  const own = new Set(nameOf(show.title));
  const years = t.filter((w) => YEAR.test(w) && !own.has(w)).map(Number);
  if (show.year && years.some((y) => y < show.year - 1)) return 0;
  const airs = nets.some((n) => has(channel, n));
  const ch = channel.join(' ');
  const showName = nameOf(show.title).join(' ');
  const mine = (ch === showName || ch.startsWith(`${showName} and `)) && nets.some((n) => has(t, n));
  const said = !!video.verified && name === 2 && /\b(series|season|show|tv)\b/.test(nets.reduce((x, n) => x.replaceAll(n, ' '), t.join(' '))) && !!show.year && years.includes(show.year);
  if (!airs && !mine && !said) return 0;
  const season = seasonOf(title);
  return 10 + kind[1] * 4 + (name === 2 ? 6 : 0) + (airs ? 4 : 0) + (has(t, 'official') ? 2 : 0) - (season > 1 ? 14 : 0);
}

/** TMDB's videos for a title, best first: trailers, then teasers. Clips, featurettes and the like aren't trailers.
 *  For a show: the one for its first season before later ones, which give the story away. */
export function rank(list, { show = false, year = null } = {}) {
  const score = (v) => {
    const name = String(v.name || '');
    let n = (/^trailer$/i.test(v.type || '') ? 40 : 20) + (v.official === false ? -5 : 0) + (/official trailer/i.test(name) ? 3 : 0);
    if (/announcement/i.test(name)) n -= 6;
    if (show) {
      const s = seasonOf(name);
      if (s > 1) n -= 25;
      else if (s === 1) n += 4;
      else if (year && v.at && new Date(v.at).getUTCFullYear() > year + 1) n -= 12;
    }
    return n;
  };
  return (list || []).filter((v) => v && /youtube/i.test(v.site || '') && /^[\w-]{6,20}$/.test(v.key || '') && /^(trailer|teaser)$/i.test(v.type || '') && !/\b(reaction|review|fan[- ]?made|concept|recap)\b/i.test(v.name || ''))
    .map((v, i) => ({ v, i, n: score(v) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => ({ ...x.v, score: x.n }));
}
