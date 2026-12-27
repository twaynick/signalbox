// When someone is removed, everything SignalBox kept about them goes too.
//
// Their password, settings, playlists, links, Plex key and phones are part of their entry in store.users, so those go
// with it. This is for what's kept elsewhere. It goes by who is still here rather than who just left, so running it
// when SignalBox starts also clears what versions before 0.96 left behind.

import * as store from './store.js';

/** Deletes whatever belongs to someone who isn't in SignalBox any more. Gives back how much of it there was. */
export function clear() {
  const db = store.get();
  const out = { progress: 0, requests: 0, plays: 0, tvs: 0 };
  // No people means a new server, or a file that lost its list of them. Either way there's nobody to compare with.
  if (!db.users.length) return out;
  const here = new Set(db.users.map((u) => String(u.id)));
  const gone = (id) => id != null && !here.has(String(id));

  for (const uid of Object.keys(db.progress)) if (gone(uid)) { delete db.progress[uid]; out.progress++; }
  for (const uid of Object.keys(db.watch || {})) if (gone(uid)) delete db.watch[uid]; // what was synced with Plex and Jellyfin
  for (const uid of Object.keys(db.years || {})) if (gone(uid)) delete db.years[uid]; // older plays, for the year in review
  for (const uid of Object.keys(db.ratings || {})) if (gone(uid)) delete db.ratings[uid]; // their stars
  const without = (list, owner) => list.filter((x) => !gone(x[owner]));
  for (const [key, owner] of [['requests', 'userId'], ['plays', 'u'], ['tvs', 'userId']]) {
    if (!Array.isArray(db[key])) continue;
    const left = without(db[key], owner);
    out[key] = db[key].length - left.length;
    if (out[key]) db[key] = left;
  }
  if (db.added) db.added = without(db.added, 'u'); // what they'd added to the library
  for (const r of db.requests) if (gone(r.decidedBy)) r.decidedBy = null; // other people's requests they approved
  for (const t of db.tvs || []) { // shared TVs that somebody else linked
    for (const uid of Object.keys(t.profileKeys || {})) if (gone(uid)) delete t.profileKeys[uid];
    if (gone(t.immichFor)) delete t.immichFor;
  }
  for (const u of db.users) if ((u.watchedWith || []).some(gone)) u.watchedWith = u.watchedWith.filter((id) => !gone(id)); // who others watched together with
  store.save();
  return out;
}

/** At start: once more, for people who were removed before SignalBox did this. */
export function tidy() {
  const n = clear();
  const said = [[n.progress, 'watch progress'], [n.requests, 'requests'], [n.plays, 'watch history'], [n.tvs, 'TVs']].filter(([x]) => x).map(([, what]) => what);
  if (said.length) console.log(`[signalbox] deleted what was left of people who were removed: ${said.join(', ')}`);
}
