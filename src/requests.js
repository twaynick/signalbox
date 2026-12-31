// Built-in requests: anyone can add a movie or show to their list; it goes straight to Radarr/Sonarr
// (right away for admins and auto-approved people, after an admin's OK for everyone else).
// Each item's live state comes from Radarr/Sonarr, with a plain reason when it isn't moving,
// so nobody has to ask the admin "when will it be ready?".

import * as store from './store.js';
import * as arr from './services/arr.js';
import { svc } from './services/catalog.js';
import { liveItems, postStages } from './services/downloads.js';
import { userById, avatarOf, avatarBgOf, autoOf } from './auth.js';
import { clearCaches as libraryClear, limitAge, ratingOk, allMovies, allShows } from './library.js';
import * as push from './push.js';
import { isInt, UpstreamError } from './util.js';

const TZ = process.env.TZ || 'America/Chicago';
const KIND_SVC = { movie: 'radarr', show: 'sonarr' };
const APP = { movie: 'Radarr', show: 'Sonarr' };

const day = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(new Date(iso));
const dayYear = (iso) => {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(d);
};
export function minutesText(sec) {
  if (sec == null) return '';
  if (sec < 90) return 'about a minute left';
  const m = Math.round(sec / 60);
  if (m < 60) return `about ${m} min left`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h >= 24 ? `about ${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'} left` : `about ${h} h${r ? ` ${r} min` : ''} left`;
}

function settings() {
  return store.get().requestSettings;
}

/** What everyone may add without an admin's OK: { movie, show }. One switch did both up to 0.131.5, see autoOf(). */
export function everyoneAuto() {
  const s = settings();
  return { movie: s.memberAutoMovies ?? !!s.memberAutoApprove, show: s.memberAutoShows ?? !!s.memberAutoApprove };
}
export function setEveryoneAuto(want) {
  const s = settings();
  const now = everyoneAuto();
  const each = want && typeof want === 'object' ? want : { movie: !!want, show: !!want };
  s.memberAutoMovies = each.movie === undefined ? now.movie : each.movie === true;
  s.memberAutoShows = each.show === undefined ? now.show : each.show === true;
  s.memberAutoApprove = s.memberAutoMovies && s.memberAutoShows;
}

/* ---------- Make, approve, deny, remove ---------- */

/** The note on a title that was in the library before it went on somebody's Watchlist: nobody had to get it. */
export const SAVED = 'Already in the library';
/** Notes on titles nobody has searched for: an admin picks a copy by hand */
const BY_HAND = ['Added without searching', 'Approved without searching'];

/** This title in Radarr/Sonarr, if it's there. Their lookup sometimes misses that, so ask the library's own list,
 *  then make sure it wasn't removed since that list was made. */
async function inLibrary(type, extId) {
  const list = await (type === 'movie' ? allMovies() : allShows()).catch(() => []);
  const hit = list.find((x) => (type === 'movie' ? x.tmdbId : x.tvdbId) === extId);
  if (!hit) return null;
  return await (type === 'movie' ? arr.movie(hit.id) : arr.series(hit.id)).catch(() => hit) ? hit : null;
}

export async function create(user, body) {
  const type = body.type === 'show' ? 'show' : body.type === 'movie' ? 'movie' : null;
  if (!type) throw new UpstreamError('Pick a movie or a show', 400);
  if (!isInt(body.extId)) throw new UpstreamError('Bad title id', 400);
  if (!svc(KIND_SVC[type])) throw new UpstreamError(`${APP[type]} isn't connected yet, so ${type === 'movie' ? 'movies' : 'shows'} can't be requested`, 400);
  const extId = Number(body.extId);
  const db = store.get();
  const mine = db.requests.find((r) => r.userId === user.id && r.type === type && r.extId === extId && r.status !== 'denied');
  if (mine) return { request: mine, already: true };

  const lib = await inLibrary(type, extId);
  const info = lib ? { title: lib.title, year: lib.year, poster: lib.poster, rating: lib.rating, libraryId: lib.id } : await arr.lookupOne(type, extId);
  if (!userById(user.id)) throw new UpstreamError('Sign in again', 401); // removed while Radarr or Sonarr was looking it up
  // A profile with a rating limit can only ask for what it could watch, and an admin always says yes first
  const limited = limitAge(user) != null;
  if (limited && !ratingOk(user, info.rating)) throw new UpstreamError(`${info.title || 'That one'} is rated ${info.rating || 'nothing'}, above what this profile can watch`, 403);
  const req = {
    id: store.nextId(), userId: user.id, type, extId,
    title: String(info.title || '').slice(0, 200), year: info.year, poster: info.poster,
    status: 'pending', createdAt: Date.now(), decidedAt: null, decidedBy: null, note: '', libraryId: null, error: '',
  };
  db.requests.unshift(req);

  // Already in the library (or already approved for someone else): nothing to approve, just track it
  const twin = db.requests.find((r) => r !== req && r.type === type && r.extId === extId && r.status === 'approved' && r.libraryId);
  if (info.libraryId || twin) {
    Object.assign(req, { status: 'approved', libraryId: info.libraryId || twin.libraryId, decidedAt: Date.now(), note: SAVED });
  } else if (user.role === 'admin' || (!limited && (autoOf(userById(user.id))[type] || everyoneAuto()[type]))) {
    // Admins can add without searching, to pick a season pack by hand. Members' requests always search.
    const search = !(user.role === 'admin' && body.search === false);
    await sendToLibrary(req, user, search ? 'Approved automatically' : 'Added without searching', { search });
  } else {
    push.notifyAdmins('requests', { title: `${user.displayName} asked for ${req.title}`, body: 'Approve or decline it on the Requests page.', page: '#/requests', tag: `request:${req.id}` }, user.id).catch(() => {});
  }
  store.saveNow();
  return { request: req };
}

async function sendToLibrary(req, by, note, opts = {}) {
  try {
    const lib = await inLibrary(req.type, req.extId);
    const added = lib ? { libraryId: lib.id } : await arr.add(req.type, req.extId, settings()[req.type], opts);
    // It was in there already, so it may well have been searched for
    if (opts.search === false && (lib || added.alreadyAdded)) note = 'Approved';
    Object.assign(req, { status: 'approved', libraryId: added.libraryId, decidedAt: Date.now(), decidedBy: by.id, note, error: '' });
  } catch (err) {
    req.error = err.message;
    throw err;
  } finally {
    arr.clearCaches();
    libraryClear(); // so its page opens straight away
    store.saveNow();
  }
  // Anyone else waiting on the same title gets it too
  for (const r of store.get().requests) {
    if (r !== req && r.status === 'pending' && r.type === req.type && r.extId === req.extId) {
      Object.assign(r, { status: 'approved', libraryId: req.libraryId, decidedAt: Date.now(), decidedBy: by.id, note: BY_HAND.includes(note) ? BY_HAND[1] : 'Approved with another request for the same title', error: '' });
      answer(r, by);
    }
  }
}

/** Tell whoever asked what the admin decided. */
function answer(r, by) {
  if (r.userId === by.id) return;
  const yes = r.status === 'approved';
  push.notify(r.userId, 'answers', {
    title: yes ? `${r.title} was approved` : `${r.title} wasn't approved`,
    body: yes ? (BY_HAND.includes(r.note) ? 'The admin is picking a copy for it.' : 'It downloads as soon as there\'s a copy.') : r.note ? `The admin said: ${r.note}` : 'The admin passed on this one.',
    page: yes && r.libraryId ? `#/${r.type}/${r.libraryId}` : '#/list', tag: `answer:${r.id}`,
  }).catch(() => {});
}

function find(id) {
  const r = store.get().requests.find((x) => x.id === Number(id));
  if (!r) throw new UpstreamError('That request is gone', 404);
  return r;
}

/** body.search false: add it without a search, so the admin can pick a season pack by hand */
export async function approve(admin, id, body = {}) {
  const r = find(id);
  if (r.status === 'approved') return { request: r };
  const search = body.search !== false;
  await sendToLibrary(r, admin, search ? 'Approved' : BY_HAND[1], { search });
  answer(r, admin);
  return { request: r };
}

export function deny(admin, id, note) {
  const r = find(id);
  if (r.status === 'approved') throw new UpstreamError('That one is already approved. Remove it from Radarr/Sonarr instead.', 400);
  Object.assign(r, { status: 'denied', decidedAt: Date.now(), decidedBy: admin.id, note: String(note || '').trim().slice(0, 200), error: '' });
  store.saveNow();
  answer(r, admin);
  return { request: r };
}

export function remove(user, id) {
  const r = find(id);
  if (r.userId !== user.id && user.role !== 'admin') throw new UpstreamError('That isn\'t on your Watchlist', 403);
  const db = store.get();
  db.requests = db.requests.filter((x) => x !== r);
  // Off the Watchlist, but they did add it to the library: their year in review still counts it
  if (r.status === 'approved' && r.note !== SAVED && r.libraryId) (db.added = db.added || []).push({ u: r.userId, type: r.type, extId: r.extId, at: r.decidedAt || r.createdAt });
  store.saveNow();
  return { ok: true };
}

/* ---------- Where each one is, in words ---------- */

export const out = (state, label, pct, why, extra = {}) => ({ state, label, pct, why, ...extra });

async function movieProgress(r) {
  const ready = () => out('ready', 'Ready', 100, r.note === SAVED ? SAVED : 'Downloaded and ready to watch', { ready: true });
  // On disk already: the library's own list says so, which saves asking Radarr about every title on a long Watchlist
  const lib = (await allMovies().catch(() => [])).find((x) => x.id === r.libraryId);
  if (lib && lib.hasFile) return ready();
  const [m, q, rss, post, live] = await Promise.all([arr.movie(r.libraryId), arr.queue('movie'), arr.rssInterval('movie'), postStages().catch(() => []), liveItems().catch(() => [])]);
  if (!m) return out('missing', 'Removed', 0, 'This movie was removed from Radarr. Ask the admin if you still want it.');
  if (m.hasFile) return ready();
  const mine = q.filter((x) => x.libraryId === r.libraryId);
  if (mine.length) return queueState(mine, 'Radarr', post, live);
  if (!m.monitored) return out('paused', 'Not wanted', 0, 'Radarr isn\'t looking for this one right now. The admin can turn it back on.');
  if (!m.isAvailable) {
    const now = Date.now();
    const digital = m.digitalRelease && Date.parse(m.digitalRelease) > now ? m.digitalRelease : null;
    const disc = m.physicalRelease && Date.parse(m.physicalRelease) > now ? m.physicalRelease : null;
    const theaters = m.inCinemas && Date.parse(m.inCinemas) > now ? m.inCinemas : null;
    if (digital) return out('unreleased', 'Not out yet', 0, `Comes out digitally ${dayYear(digital)}. It downloads automatically that day.`, { date: digital });
    if (disc) return out('unreleased', 'Not out yet', 0, `Comes out on disc ${dayYear(disc)}. It downloads automatically once it's out.`, { date: disc });
    if (theaters) return out('unreleased', 'In theaters soon', 0, `In theaters ${dayYear(theaters)}. It downloads automatically when the digital release comes out.`, { date: theaters });
    return out('unreleased', 'Not out yet', 0, 'No digital release date yet. It downloads automatically once it\'s out.');
  }
  if (BY_HAND.includes(r.note)) return out('searching', 'Not searched yet', 0, 'Added without searching, so the admin can pick a copy by hand.');
  return out('searching', 'Searching', 12, `No copy found yet. SignalBox checks again every ${rss} minutes, no need to ask.`);
}

async function showProgress(r) {
  const [s, q, rss] = await Promise.all([arr.series(r.libraryId), arr.queue('show'), arr.rssInterval('show')]);
  if (!s) return out('missing', 'Removed', 0, 'This show was removed from Sonarr. Ask the admin if you still want it.');
  const st = s.statistics || {};
  const have = Number(st.episodeFileCount) || 0;
  const want = Number(st.episodeCount) || 0;
  const mine = q.filter((x) => x.libraryId === r.libraryId);
  const next = s.nextAiring && Date.parse(s.nextAiring) > Date.now() ? s.nextAiring : null;

  if (mine.length) {
    const [post, live] = await Promise.all([postStages().catch(() => []), liveItems().catch(() => [])]);
    const base = queueState(mine, 'Sonarr', post, live);
    if (have > 0 && base.state === 'downloading') {
      const eps = mine.filter((x) => x.episode).map((x) => x.episode).sort((a, b) => a.season - b.season || a.number - b.number);
      const now = eps.length === 1 ? `S${eps[0].season} E${eps[0].number} downloading now` : `${mine.length} more downloading now`;
      return out('partial', `${have} of ${want} ready`, want ? Math.round((have / want) * 100) : base.pct,
        [`${have} episode${have === 1 ? ' is' : 's are'} ready to watch`, now, base.speed].filter(Boolean).join(' · '), { have, want, secondsLeft: base.secondsLeft, speedBps: base.speedBps, speed: base.speed, downloadPct: base.pct });
    }
    return { ...base, have, want };
  }
  if (want > 0 && have >= want) {
    return out('ready', 'Ready', 100, next ? `All caught up · next episode ${day(next)}` : `All ${have} episode${have === 1 ? '' : 's'} ready to watch`, { ready: true, have, want });
  }
  if (want === 0) {
    return next
      ? out('unreleased', 'Not out yet', 0, `First episode airs ${dayYear(next)}. It downloads automatically after it airs.`, { date: next })
      : out('unreleased', 'Not out yet', 0, 'No air date yet. Episodes download automatically as they air.');
  }
  if (have > 0) {
    return out('partial', `${have} of ${want} ready`, Math.round((have / want) * 100),
      `${have} ready to watch. Sonarr is still looking for the other ${want - have} and checks every ${rss} minutes.`, { have, want });
  }
  if (!s.monitored) return out('paused', 'Not wanted', 0, 'Sonarr isn\'t looking for this one right now. The admin can turn it back on.');
  if (BY_HAND.includes(r.note)) return out('searching', 'Not searched yet', 0, 'Added without searching, so the admin can pick a season pack. New episodes still download as they air.', { have, want });
  return out('searching', 'Searching', 12, `No copies found yet. SignalBox checks again every ${rss} minutes, no need to ask.`, { have, want });
}

const CLIENT_NAME = { sabnzbd: 'SABnzbd', qbittorrent: 'qBittorrent' };
const DOING = {
  Unpacking: 'unpacking it', Moving: 'moving the files', Repairing: 'repairing it', Verifying: 'checking it', Checking: 'checking the files',
  'Waiting to unpack': 'about to unpack it', 'Fetching repair blocks': 'fetching repair blocks', 'Running script': 'running its finishing script',
};

/** One or more queue entries for the same title, as a single state.
 *  post: what the download clients are doing with finished downloads (unpacking, moving), matched by download id or name. */
function queueState(items, app, post = [], live = []) {
  // The client's own numbers are live; Radarr/Sonarr's copy can be a minute old
  const same = (x, l) => (l.id && x.downloadId && String(l.id).toLowerCase() === x.downloadId.toLowerCase()) || (l.name && l.name === x.title);
  items = items.map((x) => {
    const l = live.find((y) => same(x, y));
    if (!l) return x;
    return { ...x, sizeBytes: l.sizeBytes || x.sizeBytes, leftBytes: l.leftBytes != null ? l.leftBytes : x.leftBytes, secondsLeft: l.secondsLeft != null ? l.secondsLeft : x.secondsLeft, speedBps: l.speedBps || 0, live: true };
  });
  const speedBps = items.reduce((a, x) => a + (x.speedBps || 0), 0);
  const size = items.reduce((a, x) => a + x.sizeBytes, 0);
  const left = items.reduce((a, x) => a + x.leftBytes, 0);
  const pct = size > 0 ? Math.round(((size - left) / size) * 100) : 0;
  const secs = items.map((x) => x.secondsLeft).filter((x) => x != null);
  const secondsLeft = secs.length ? Math.max(...secs) : null;
  const stuck = items.find((x) => x.health === 'warning' || x.health === 'error' || x.state === 'failedpending' || x.state === 'failed');
  if (stuck && (stuck.state === 'importpending' || stuck.state === 'importblocked' || stuck.state === 'failedpending' || stuck.state === 'failed')) {
    return out('stuck', 'Needs the admin', pct, `Downloaded, but ${app} couldn't move it into the library${stuck.problem ? ` (${stuck.problem.slice(0, 120)})` : ''}. The admin can see this too.`, { problem: stuck.problem });
  }
  // Radarr/Sonarr still call a download "downloading" while SABnzbd unpacks it, so ask the client what it's doing
  const pp = items.map((x) => post.find((p) => (p.id && x.downloadId && p.id.toLowerCase() === x.downloadId.toLowerCase()) || (p.name && p.name === x.title))).find(Boolean);
  if (pp && !items.some((x) => x.state === 'importing')) {
    const label = pp.percent != null ? `${pp.stage} ${pp.percent}%` : pp.stage;
    return out('unpacking', label, pp.percent != null ? pp.percent : 100,
      `Downloaded · ${CLIENT_NAME[pp.client] || 'The download client'} is ${DOING[pp.stage] || 'finishing it'}. Then ${app} moves it into the library.`, { stage: pp.stage });
  }
  if (items.some((x) => x.state === 'importing')) {
    return out('importing', 'Importing', 100, `Downloaded · ${app} is moving it into the library now`, { stage: 'Importing' });
  }
  if (items.some((x) => x.state === 'importpending' || x.status === 'completed')) {
    return out('importing', 'Almost ready', 100, 'Finished downloading · moving it into the library now');
  }
  if (items.every((x) => x.status === 'paused')) return out('queued', 'Paused', pct, 'Downloads are paused right now. It picks up where it left off when they resume.');
  if (items.every((x) => x.status === 'queued' || x.status === 'delay')) {
    return out('queued', 'In line', pct, items.some((x) => x.status === 'delay') ? 'Waiting a little in case a better copy shows up, then it starts' : 'In line to download, behind other downloads');
  }
  const what = items.length > 1 ? `${items.length} episodes downloading` : '';
  // The client's own guess first (it knows the queue order), else the bytes left at the current speed
  const eta0 = secondsLeft != null ? secondsLeft : speedBps > 0 ? Math.round(left / speedBps) : null;
  const eta = minutesText(eta0);
  const speed = speedBps > 0 ? speedText(speedBps) : '';
  return out('downloading', `Downloading ${pct}%`, pct, [what, speed, eta ? eta.charAt(0).toUpperCase() + eta.slice(1) : 'Working out the time left'].filter(Boolean).join(' · '), { secondsLeft: eta0, speedBps, speed });
}

/** 12.4 MB/s */
export function speedText(bps) {
  const mb = bps / 1048576;
  if (mb >= 100) return `${Math.round(mb)} MB/s`;
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
}

export async function progressOf(r) {
  if (r.status === 'pending') return out('waiting', 'Waiting for OK', 0, r.error ? 'The admin tried to approve this, but it didn\'t go through yet' : 'An admin needs to approve this first. You\'ll see it start here.');
  if (r.status === 'denied') return out('denied', 'Not approved', 0, r.note ? `The admin said: ${r.note}` : 'The admin passed on this one');
  if (!r.libraryId) return out('waiting', 'Waiting', 0, 'Getting it set up');
  if (!svc(KIND_SVC[r.type])) return out('unknown', 'Unknown', 0, `${APP[r.type]} isn't connected right now`);
  try {
    return r.type === 'movie' ? await movieProgress(r) : await showProgress(r);
  } catch (err) {
    return out('unknown', 'Checking…', 0, `Couldn't reach ${APP[r.type]} just now. It'll try again in a moment.`);
  }
}

const shape = (r, p, withWho) => ({
  id: r.id, type: r.type, extId: r.extId, libraryId: r.status === 'approved' ? r.libraryId : null, title: r.title, year: r.year, poster: r.poster, status: r.status,
  createdAt: r.createdAt, decidedAt: r.decidedAt, note: r.note, error: r.error, progress: p,
  ...(withWho ? { who: (() => { const u = userById(r.userId); return u ? { id: u.id, name: u.displayName, color: u.color, avatar: avatarOf(u), avatarBg: avatarBgOf(u) } : { id: r.userId, name: 'Removed person', color: '#8798ad' }; })() } : {}),
});

export const ORDER = { stuck: 0, downloading: 1, partial: 2, unpacking: 3, importing: 3, queued: 4, waiting: 5, searching: 6, unreleased: 7, unknown: 8, paused: 9, ready: 10, missing: 11, denied: 12 };

/** Someone's own list, or (admins) everyone's. */
export async function list(user, everyone = false) {
  const db = store.get();
  const mine = everyone && user.role === 'admin' ? db.requests : db.requests.filter((r) => r.userId === user.id);
  // Everything waiting for an OK first, so a long Watchlist never pushes one out
  const first = [...mine.filter((r) => r.status === 'pending'), ...mine.filter((r) => r.status !== 'pending')].slice(0, 500);
  const items = await Promise.all(first.map(async (r) => shape(r, await progressOf(r), everyone)));
  items.sort((a, b) => (ORDER[a.progress.state] ?? 20) - (ORDER[b.progress.state] ?? 20) || b.createdAt - a.createdAt);
  return { items, pending: db.requests.filter((r) => r.status === 'pending').length };
}

export const pendingCount = () => store.get().requests.filter((r) => r.status === 'pending').length;
