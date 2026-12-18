// SignalBox's own alerts, sent to an ntfy topic when one is set (Settings → Services → ntfy) and to Gotify when it's connected:
// a service that stops answering (after two checks in a row, so a blip doesn't wake anyone),
// the same service coming back, and requests waiting for approval.

import { byId, links, svc } from './services/catalog.js';
import * as services from './services/index.js';
import * as ntfy from './services/ntfy.js';
import { gotifySend } from './services/everyday2.js';
import * as requests from './requests.js';

const state = { started: false, down: new Map(), alerted: new Set(), pending: null, primed: false };
export const reset = () => { state.down.clear(); state.alerted.clear(); state.pending = null; state.primed = false; };

const ntfyOn = () => { const s = svc('ntfy'); return !!(s && s.alertTopic); };
const on = () => ntfyOn() || !!svc('gotify');

/** One round: compare with last time and send what changed. Gives back the alerts it sent. */
export async function check() {
  if (!on()) { reset(); return []; }
  const sent = [];
  const send = async (a) => {
    const ways = [ntfyOn() ? ntfy.publish(a) : null, svc('gotify') ? gotifySend(a) : null].filter(Boolean);
    const done = await Promise.allSettled(ways);
    for (const d of done) if (d.status === 'rejected') console.error(`[signalbox] alert not sent: ${d.reason.message}`);
    if (done.some((d) => d.status === 'fulfilled')) sent.push(a.title);
  };
  const h = await services.health();
  for (const x of h.services) {
    if (x.id === 'ntfy' || x.id === 'gotify') continue; // they can't tell us they're down
    if (!x.up) {
      const n = (state.down.get(x.id) || 0) + 1;
      state.down.set(x.id, n);
      if (n === 2 && state.primed && !state.alerted.has(x.id)) {
        state.alerted.add(x.id);
        await send({ title: `${x.name} is down`, message: x.error || 'It stopped answering.', priority: 4, tags: ['rotating_light'], click: (links(x.id) || {}).local || '' });
      }
    } else {
      state.down.delete(x.id);
      if (state.alerted.delete(x.id)) await send({ title: `${x.name} is back up`, message: `${byId(x.id).name} is answering again.`, priority: 3, tags: ['white_check_mark'] });
    }
  }
  const pending = requests.pendingCount();
  if (state.primed && state.pending != null && pending > state.pending) {
    await send({ title: pending === 1 ? 'A request is waiting' : `${pending} requests are waiting`, message: 'Someone asked for something new. Approve or decline it on the Requests page.', priority: 3, tags: ['inbox_tray'] });
  }
  state.pending = pending;
  state.primed = true; // the first round only learns what's normal
  return sent;
}

/** Check every minute in the background (the timer never keeps SignalBox running on its own). */
export function start(every = 60000) {
  if (state.started) return;
  state.started = true;
  const t = setInterval(() => { check().catch(() => {}); }, every);
  t.unref();
}
