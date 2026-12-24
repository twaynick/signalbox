// Watch together, the player's side: keeps one video in step with a room on the server (src/together.js).
// Shared by the web player (app.js) and the TV page (tv/tv.js), so it sticks to JavaScript that older TVs know.
//
// The server says where the video should be and whether it's running. Every quarter of a second this compares that
// with where the video is: a little off, and it plays a touch faster or slower until it fits; far off, it jumps.

const NUDGE = 0.12; // seconds off before it's worth doing something about it
const CLOSE = 0.03; // and close enough to stop
const JUMP = 1.5; // further off than this, jumping beats catching up

/**
 * call(path, body, keepalive): one call to the server, under /together.
 * loose: this one can't change its speed smoothly, so the others follow it, and it pauses for a moment when it's ahead
 * video: { key, dur(), now(), loaded() (told to load anything yet), ready(), paused(), ended(), play() → promise, pause(), jump(seconds), rate(x) }
 * on: { room(view), note(text), item(view), tap(show), over(message) }
 */
export function watchTogether({ call, code, me = '', screen = '', loose = false, video, on }) {
  let room = null; // the last answer from the server
  let shift = null; // server clock minus ours, from the quickest answers lately
  const trips = [];
  let stopped = false;
  let noted = -1;
  let cue = -1; // the last jump we've acted on
  let aimed = 0; // when we last jumped, so a jump gets time to land
  let playing = null; // what we last told the video to do; anything else it does was its person (or a headphone button)
  let tapNeeded = false;
  let slowSince = 0;
  let said = '';
  let saidAt = 0;
  let sending = false;
  let queued = null;
  let bent = 1;
  let holding = 0; // a loose one that's ahead stands still until then
  let handled = false; // moved on to the next one: this video is done

  const tick = () => performance.now();
  const path = `/together/${encodeURIComponent(code)}`;

  /** How long the trip took tells how old the answer is. The quickest of the last few trips says it best. */
  function learn(v, t0, t1) {
    const trip = Math.max(0, t1 - t0 - (v.took || 0));
    trips.push({ trip, shift: v.now - (t1 - trip / 2) });
    if (trips.length > 10) trips.shift();
    shift = trips.reduce((a, b) => (b.trip < a.trip ? b : a)).shift;
  }
  const serverNow = () => tick() + (shift || 0);
  const due = () => room.running && serverNow() >= room.since;
  const target = () => {
    const at = room.running ? room.pos + Math.max(0, serverNow() - room.since) / 1000 : room.pos;
    const d = video.dur();
    return d ? Math.min(at, d) : at;
  };

  function take(v) {
    if (stopped || !v || (room && v.now < room.now)) return; // answers can overtake each other
    const fresh = !room || v.rev !== room.rev;
    room = v;
    if (v.note && v.note.n > noted) { if (noted >= 0) on.note(v.note.text); noted = v.note.n; } else if (noted < 0) noted = v.note ? v.note.n : 0;
    if (v.key !== video.key) { if (!handled) { handled = true; on.item(v); } return; }
    if (fresh) on.room(v);
    steer();
  }

  function rate(x) { if (x !== bent) { bent = x; video.rate(x); } }
  function start() {
    if (playing === true && !video.paused()) return;
    playing = true;
    const p = video.play();
    if (p && p.catch) p.then(() => { if (tapNeeded) { tapNeeded = false; on.tap(false); } }, (err) => {
      // Phones don't let a video with sound start by itself until its person has touched the page
      if (err && err.name === 'NotAllowedError' && !stopped) { playing = null; tapNeeded = true; on.tap(true); tell(); }
    });
  }
  function halt() { if (playing !== false || !video.paused()) { playing = false; video.pause(); } }
  function jump(to) { aimed = tick(); holding = 0; video.jump(to); }

  function steer() {
    if (stopped || !room || handled || room.key !== video.key) return;
    const landing = tick() - aimed < 15000 && !video.ready();
    if (cue !== room.cue) { // a new place for everyone
      cue = room.cue;
      if (!room.running) halt();
      if (!video.loaded() || Math.abs(video.now() - target()) > 0.3) jump(target());
      tell();
      return;
    }
    if (!due()) {
      rate(1);
      halt();
      if (!landing && !video.ended() && Math.abs(video.now() - room.pos) > (room.paused ? 0.35 : 0.5) && tick() - aimed > 1200) jump(room.pos);
    } else if (video.ended()) rate(1);
    else if (tapNeeded || tick() < holding) { /* waiting for a tap, or for the others */ } else if (!landing) {
      const off = video.now() - target();
      if (loose && Math.abs(off) < 10) {
        if (off > 0.4 && !video.paused() && tick() - aimed > 1500) { aimed = tick() + off * 1000; holding = aimed; halt(); }
      } else if (Math.abs(off) > JUMP) {
        // Aim a little ahead when we're behind: loading there takes a moment, and the others don't stop for it
        if (tick() - aimed > 4000) jump(target() + (off < 0 && !video.paused() ? 0.4 : 0));
      } else if (Math.abs(off) > NUDGE || (bent !== 1 && Math.abs(off) > CLOSE)) {
        const by = Math.min(0.1, Math.max(0.02, Math.abs(off) * 0.2));
        rate(Math.round((off > 0 ? 1 - by : 1 + by) * 100) / 100);
      } else rate(1);
      if (video.paused() && tick() >= holding) start();
    }
    tell();
  }

  function state() {
    if (document.hidden && video.paused()) return 'away';
    if (video.ended()) return 'ended';
    if (tapNeeded) return 'loading';
    if (!video.ready()) {
      if (!slowSince) slowSince = tick();
      // A hiccup shorter than this isn't worth stopping everyone for
      return room && due() && said === 'playing' && tick() - slowSince < 700 ? 'playing' : room && due() && (said === 'playing' || said === 'stalled') ? 'stalled' : 'loading';
    }
    slowSince = 0;
    return room && due() && !video.paused() ? 'playing' : 'ready';
  }

  /** Checks in: at once when our state changed, otherwise every 2 seconds */
  function tell(act) {
    if (stopped || !room || (handled && !act)) return;
    const s = state();
    if (!act && s === said && tick() - saidAt < (s === 'loading' ? 1000 : 2000)) return;
    const body = { me: room.me, key: video.key, cue, pos: Math.round(video.now() * 1000) / 1000, dur: video.dur(), state: s, ...(act || {}) };
    if (sending) { if (act) queued = act; return; }
    said = s;
    saidAt = tick();
    sending = true;
    const t0 = tick();
    call(`${path}/sync`, body).then((v) => { learn(v, t0, tick()); sending = false; take(v); }, (err) => { sending = false; trouble(err); })
      .then(() => { if (queued) { const q = queued; queued = null; tell(q); } });
  }

  let failed = 0;
  let rejoining = false;
  function trouble(err) {
    if (stopped) return;
    if (err && err.status === 404) { stop(); on.over('This watch together has ended. Your video carries on by itself.'); return; }
    if (err && err.status === 401) { stop(); return; }
    if (err && err.status === 409 && !rejoining) { // away too long (a phone in a pocket): come back in
      rejoining = true;
      enter().then(() => { rejoining = false; }, () => { rejoining = false; });
      return;
    }
    failed += 1;
  }

  async function enter() {
    const t0 = tick();
    const v = await call(`${path}/join`, { me: room ? room.me : me, on: screen, loose });
    learn(v, t0, tick());
    failed = 0;
    if (noted < 0) noted = v.note ? v.note.n : 0;
    take(v);
    return v;
  }

  /** Always one call open, so what others do gets here straight away */
  async function listen() {
    while (!stopped) {
      try {
        const v = await call(`${path}/wait?me=${encodeURIComponent(room.me)}&rev=${room.rev}`);
        failed = 0;
        take(v);
      } catch (err) {
        trouble(err);
        await new Promise((r) => setTimeout(r, Math.min(8000, 500 * 2 ** Math.min(4, failed))));
      }
      if (handled) return;
    }
  }

  const timer = setInterval(steer, 250);
  const seen = () => { if (!document.hidden) { aimed = 0; steer(); } };
  document.addEventListener('visibilitychange', seen);
  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', seen);
    if (bent !== 1) video.rate(1);
  }

  return {
    async begin() { const v = await enter(); listen(); return v; },
    stop,
    view: () => room,
    invite: (id) => call(`${path}/invite`, { me: room.me, id }).then(take),
    /** Its person pressed something */
    toggle() {
      if (!room) return;
      if (tapNeeded) this.tapped();
      else if (room.paused) tell({ act: 'play' });
      else { halt(); tell({ act: 'pause' }); room = { ...room, paused: true, running: false, pos: video.now() }; on.room(room); }
    },
    seek(to) { if (!room) return; tell({ act: 'seek', to }); },
    next(kind, id) { tell({ act: 'next', from: video.key, kind, id }); },
    /** The video paused or started without us asking: a lock screen or headphone button. Not when the phone was put away. */
    happened(what) {
      if (stopped || !room || handled || playing === null || video.ended()) return;
      if (what === 'pause' && playing === true && !document.hidden && video.ready() && !room.paused) { playing = false; tell({ act: 'pause' }); } else if (what === 'play' && playing === false && room.paused) { playing = true; tell({ act: 'play' }); }
    },
    tapped() { tapNeeded = false; on.tap(false); playing = null; if (due()) start(); steer(); },
    leave() { if (room) call(`${path}/leave`, { me: room.me }, true).catch(() => {}); stop(); },
  };
}
