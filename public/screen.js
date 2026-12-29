// The screen of a VM: noVNC draws it and handles the mouse, touch and a real keyboard. This adds what a phone
// needs (an on-screen keyboard, held Ctrl/Alt) and typing out a text, and lets it talk over SignalBox's own
// WebSocket, which carries notes from SignalBox besides the picture (see src/term.js).
import RFB from './vendor/novnc/core/rfb.js';

const SHIFT = [0xffe1, 'ShiftLeft'];
export const KEYS = {
  Esc: [0xff1b, 'Escape'], Tab: [0xff09, 'Tab'], Enter: [0xff0d, 'Enter'], Backspace: [0xff08, 'Backspace'], Delete: [0xffff, 'Delete'],
  '↑': [0xff52, 'ArrowUp'], '↓': [0xff54, 'ArrowDown'], '←': [0xff51, 'ArrowLeft'], '→': [0xff53, 'ArrowRight'],
  Ctrl: [0xffe3, 'ControlLeft'], Alt: [0xffe9, 'AltLeft'], Win: [0xffeb, 'MetaLeft'],
  F1: [0xffbe, 'F1'], F2: [0xffbf, 'F2'], F8: [0xffc5, 'F8'], F10: [0xffc7, 'F10'], F12: [0xffc9, 'F12'],
};

// A VM gets keys, not letters: which key makes a letter depends on the keyboard set inside the VM. This is a US one.
const US = new Map([[' ', ['Space', false]]]);
for (let i = 0; i < 26; i++) { const c = String.fromCharCode(97 + i); US.set(c, [`Key${c.toUpperCase()}`, false]); US.set(c.toUpperCase(), [`Key${c.toUpperCase()}`, true]); }
[...'1234567890'].forEach((c, i) => { US.set(c, [`Digit${c}`, false]); US.set('!@#$%^&*()'[i], [`Digit${c}`, true]); });
for (const [code, a, b] of [['Minus', '-', '_'], ['Equal', '=', '+'], ['BracketLeft', '[', '{'], ['BracketRight', ']', '}'], ['Backslash', '\\', '|'], ['Semicolon', ';', ':'], ['Quote', '\'', '"'], ['Backquote', '`', '~'], ['Comma', ',', '<'], ['Period', '.', '>'], ['Slash', '/', '?']]) { US.set(a, [code, false]); US.set(b, [code, true]); }

const keysym = (c) => { const p = c.codePointAt(0); return p >= 0x20 && p <= 0xff ? p : 0x01000000 | p; };

export class Screen {
  constructor(box, { onState, onHeld }) {
    this.box = box;
    this.onState = onState;
    this.onHeld = onHeld;
    this.held = new Set();
    this.rfb = null;
    this.zoomed = false;
    this.#keyboard();
  }

  /** Starts on a connected WebSocket. Gives back what to call with each piece of picture that arrives. */
  start(sock, password) {
    this.stop();
    const ch = {
      binaryType: 'arraybuffer', protocol: '', readyState: 'open', onopen: null, onmessage: null, onclose: null, onerror: null,
      send: (d) => { if (sock.readyState === 1) sock.send(d); }, close: () => { sock.close(); setTimeout(closed, 0); }, // noVNC waits to hear that it closed
    };
    const closed = () => { if (ch.readyState === 'closed') return; ch.readyState = 'closed'; if (ch.onclose) ch.onclose({ code: 1000, reason: '', wasClean: true }); };
    const rfb = new RFB(this.box, ch, { credentials: { password } });
    this.rfb = rfb;
    rfb.background = 'transparent';
    rfb.showDotCursor = true; // some systems hide the pointer until they're loaded
    rfb.focusOnClick = !matchMedia('(pointer: coarse)').matches; // on a phone a tap mustn't close the keyboard
    rfb.qualityLevel = 6;
    rfb.compressionLevel = 2;
    this.zoom(this.zoomed);
    rfb.addEventListener('connect', () => { this.onState('on'); if (rfb.focusOnClick) rfb.focus({ preventScroll: true }); });
    rfb.addEventListener('securityfailure', () => this.onState('refused'));
    rfb.addEventListener('credentialsrequired', () => this.onState('refused'));
    rfb.addEventListener('disconnect', () => { if (this.rfb === rfb) this.rfb = null; this.onState('off'); });
    return { data: (buf) => { if (ch.onmessage) ch.onmessage({ data: buf }); }, closed };
  }

  stop() { const r = this.rfb; this.rfb = null; if (r) r.disconnect(); this.#letGo(); }

  /** Fit the whole screen, or show it at its real size and drag it around. */
  zoom(on) {
    this.zoomed = on;
    if (!this.rfb) return;
    this.rfb.scaleViewport = !on;
    this.rfb.clipViewport = on;
    this.rfb.dragViewport = on;
  }

  key(name) {
    if (!this.rfb) return;
    this.rfb.sendKey(...KEYS[name]);
    this.#letGo();
  }

  ctrlAltDel() { if (this.rfb) this.rfb.sendCtrlAltDel(); }

  /** Ctrl, Alt or Win: stays down for the next key. */
  hold(name) {
    if (!this.rfb) return;
    const on = !this.held.has(name);
    if (on) this.held.add(name); else this.held.delete(name);
    this.rfb.sendKey(...KEYS[name], on);
    this.onHeld(this.held);
  }

  #letGo() {
    if (this.rfb) for (const n of this.held) this.rfb.sendKey(...KEYS[n], false);
    this.held.clear();
    this.onHeld(this.held);
  }

  #char(c) {
    if (!this.rfb) return;
    if (c === '\n' || c === '\r') this.rfb.sendKey(...KEYS.Enter);
    else if (c === '\t') this.rfb.sendKey(...KEYS.Tab);
    else {
      const [code, shift] = US.get(c) || ['', false];
      if (shift) this.rfb.sendKey(...SHIFT, true);
      this.rfb.sendKey(keysym(c), code);
      if (shift) this.rfb.sendKey(...SHIFT, false);
    }
    if (this.held.size) this.#letGo();
  }

  /** Types a text, slowly enough for a boot menu or a login prompt to keep up. */
  async type(text) {
    for (const c of text.replace(/\r\n/g, '\n').slice(0, 5000)) {
      if (!this.rfb) return;
      this.#char(c);
      await new Promise((r) => { setTimeout(r, 12); });
    }
  }

  // The phone's keyboard types into a hidden box, and what changed in the box goes to the VM. It always holds a few
  // spaces, so Backspace has something to take away.
  #keyboard() {
    const PAD = '        ';
    const ta = document.createElement('textarea');
    ta.className = 'scr-input';
    for (const [k, v] of Object.entries({ autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false', tabindex: '-1', 'aria-label': 'Type to the VM' })) ta.setAttribute(k, v);
    let was = PAD;
    const reset = () => { ta.value = PAD; was = PAD; ta.setSelectionRange(PAD.length, PAD.length); };
    ta.addEventListener('focus', reset);
    ta.addEventListener('keydown', (e) => {
      const name = { Escape: 'Esc', Tab: 'Tab', Enter: 'Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[e.key];
      if (name && !e.isComposing) { e.preventDefault(); this.key(name); }
    });
    ta.addEventListener('input', (e) => {
      const a = [...was];
      const b = [...ta.value];
      let same = 0;
      while (same < a.length && same < b.length && a[same] === b[same]) same++;
      for (let i = same; i < a.length; i++) this.key('Backspace');
      for (const c of b.slice(same)) this.#char(c);
      was = ta.value;
      if (!e.isComposing && (was.length > 60 || was.length < PAD.length)) reset();
    });
    this.box.append(ta);
    this.input = ta;
  }

  /** Shows or hides the phone's keyboard. Has to run inside the tap, or the iPhone doesn't show it. */
  keyboard() { if (document.activeElement === this.input) this.input.blur(); else this.input.focus({ preventScroll: true }); }
}
