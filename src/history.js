// What one person watched in Plex and Jellyfin between two moments, for the year in review (src/year.js).
//
// Tautulli and Jellystat know when each session started and how long it really played, so they're asked first (exact: true).
// Plex itself only remembers when a title counted as watched, and Jellyfin only the last time each title was played.
// Those two fill in what Tautulli and Jellystat missed, with the length of the title as the time (exact: false).

import * as store from './store.js';
import { matchNames } from './auth.js';
import { svc } from './services/catalog.js';
import * as media2 from './services/media2.js';
import * as tautulli from './services/tautulli.js';
import { SERVERS, plexAccounts, plexHistory, plexDetails, jellyfinDetails } from './services/watch.js';
import * as watchsync from './watchsync.js';

const low = (s) => String(s || '').trim().toLowerCase();

/** This person's account number in Plex. The saved token may read everyone's history, so this has to be sure. In order:
 *  the number Plex gave when they connected their account, the owner's for whoever an admin set to it, or the one account
 *  with the name an admin gave them here. Never a name they can pick themselves, here or in Plex. */
async function plexWho(u, linked, out) {
  const own = linked && linked.own ? u.plexAuth : null;
  if (own && own.owner) return ownerOf(await plexAccounts());
  if (own && own.num) return { id: own.num, name: '' };
  const list = await plexAccounts();
  if (linked && !own) return ownerOf(list);
  if (((u.links && u.links.watchPlex) || 'auto') !== 'auto') return null;
  const hits = list.filter((a) => a.id !== 1 && matchNames(u).includes(low(a.name)));
  if (hits.length === 1) return hits[0];
  if (own) out.relink = true; // connected before 0.98, which didn't keep the number
  return null;
}
const ownerOf = (list) => list.find((a) => a.id === 1) || { id: 1, name: '' };

async function fromPlex(u, linked, from, to, out) {
  const who = await plexWho(u, linked, out);
  if (!who) return false;
  const [mine, sessions] = await Promise.all([
    plexHistory(who.id, from, to),
    svc('tautulli') ? tautulli.history(who, from, to).then(plexDetails, () => { out.failed.push('Tautulli'); return []; }) : [],
  ]);
  out.items.push(...sessions.map((x) => ({ ...x, exact: true })), ...mine.map((x) => ({ ...x, exact: false, start: x.at - x.dur * 1000, end: x.at, sec: x.dur, done: true })));
  if (svc('tautulli') && !out.failed.includes('Tautulli')) out.timed.push('Plex');
  return true;
}

async function fromJellyfin(linked, from, to, out) {
  const [mine, sessions] = await Promise.all([
    SERVERS.jellyfin.read(linked.as, from),
    svc('jellystat') ? media2.jellystatHistory(linked.as, from, to).then((l) => jellyfinDetails(linked.as, l), () => { out.failed.push('Jellystat'); return []; }) : [],
  ]);
  // Its date is the start of the last viewing in some versions and the end in others, so allow for both
  out.items.push(...sessions.map((x) => ({ ...x, exact: true })), ...mine.filter((x) => x.at >= from && x.at < to).map((x) => ({ ...x, exact: false, start: x.at - x.dur * 1000, end: x.at + x.dur * 1000, sec: x.done ? x.dur : x.pos })));
  if (svc('jellystat') && !out.failed.includes('Jellystat')) out.timed.push('Jellyfin');
  return true;
}

/** { items, from: ['Plex', 'Jellyfin'], timed: [the ones with real playing times], failed: [names], relink: they have to connect Plex again } */
export async function outside(who, from, to) {
  const out = { items: [], from: [], timed: [], failed: [], relink: false };
  const u = store.get().users.find((x) => x.id === who.id);
  if (!u) return out;
  const src = await watchsync.sources(u).catch(() => { out.failed.push('Jellyfin'); return []; });
  const run = async (name, fn) => {
    try { if (await fn()) out.from.push(name); } catch (err) { out.failed.push(name); console.error(`[signalbox] year in review, ${name}: ${err.message}`); }
  };
  const jf = src.find((x) => x.server === 'jellyfin');
  await Promise.all([
    svc('plex') ? run('Plex', () => fromPlex(u, src.find((x) => x.server === 'plex'), from, to, out)) : null,
    svc('jellyfin') && jf ? run('Jellyfin', () => fromJellyfin(jf, from, to, out)) : null,
  ]);
  out.from.sort().reverse(); // Plex, Jellyfin
  return out;
}
