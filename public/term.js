// A small terminal for the browser: enough of xterm's language for shells, top, htop, nano, vim and
// less. Written here instead of pulling in xterm.js, because SignalBox has no dependencies and its
// Content-Security-Policy doesn't allow the <style> tags xterm.js adds.
//
//   const t = new Terminal(element, { onData: (text) => send(text), onResize: (cols, rows) => … });
//   t.write(bytes);   // what the shell printed (Uint8Array or string)
//   t.fit();          // size to the element; call again when it changes
//
// The screen is a grid of rows (divs) made of runs of same-looking cells (spans), redrawn row by row
// only where something changed, once per animation frame.

const DEF = Object.freeze({ fg: null, bg: null, f: 0 });
const BOLD = 1; const DIM = 2; const ITALIC = 4; const UNDER = 8; const INVERSE = 16; const HIDDEN = 32; const STRIKE = 64;
const FG = '#d7dde8'; const BG = '#07090d';
const SCROLLBACK = 1000;

// The 16 basic colours, tuned for SignalBox's dark background
const BASE16 = ['#1b2029', '#ff5470', '#00d68f', '#ffc230', '#4aa3ff', '#d36cff', '#00e5ff', '#c8d6e5',
  '#5c6b80', '#ff7a90', '#3dffb0', '#ffd866', '#7cbcff', '#e39bff', '#7ff3ff', '#ffffff'];
const PALETTE = (() => {
  const p = BASE16.slice();
  const v = [0, 95, 135, 175, 215, 255];
  const hex = (n) => n.toString(16).padStart(2, '0');
  for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) p.push(`#${hex(v[r])}${hex(v[g])}${hex(v[b])}`);
  for (let i = 0; i < 24; i++) { const c = hex(8 + i * 10); p.push(`#${c}${c}${c}`); }
  return p;
})();

// DEC line drawing (ESC ( 0), used by dialogs, mc, tmux borders and the like
const LINES = { '`': '◆', a: '▒', b: '␉', c: '␌', d: '␍', e: '␊', f: '°', g: '±', h: '␤', i: '␋', j: '┘', k: '┐', l: '┌', m: '└', n: '┼', o: '⎺', p: '⎻', q: '─', r: '⎼', s: '⎽', t: '├', u: '┤', v: '┴', w: '┬', x: '│', y: '≤', z: '≥', '{': 'π', '|': '≠', '}': '£', '~': '·' };

const isWide = (cp) => (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || (cp >= 0xac00 && cp <= 0xd7a3)
  || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6)
  || (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x1f900 && cp <= 0x1f9ff) || (cp >= 0x20000 && cp <= 0x3fffd);
const isCombining = (cp) => (cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0x20e3;

const blankLine = (cols, a = DEF) => ({ c: new Array(cols).fill(' '), a: new Array(cols).fill(a), wrapped: false });

export class Terminal {
  constructor(el, { onData = () => {}, onResize = () => {}, onTitle = () => {} } = {}) {
    this.onData = onData;
    this.onResize = onResize;
    this.onTitle = onTitle;
    this.el = el;
    el.classList.add('term');
    this.view = document.createElement('div');
    this.view.className = 'term-view';
    this.sbEl = document.createElement('div');
    this.screenEl = document.createElement('div');
    this.screenEl.className = 'term-screen';
    this.view.append(this.sbEl, this.screenEl);
    this.input = document.createElement('textarea');
    this.input.className = 'term-input';
    Object.assign(this.input, { autocapitalize: 'off', autocomplete: 'off', spellcheck: false, rows: 1 });
    this.input.setAttribute('autocorrect', 'off');
    this.input.setAttribute('aria-label', 'Terminal input');
    el.append(this.view, this.input);
    this.decoder = new TextDecoder('utf-8');
    this.cols = 80;
    this.rows = 24;
    this.reset();
    this.#listen();
  }

  /* ── state ── */

  reset() {
    this.main = Array.from({ length: this.rows }, () => blankLine(this.cols));
    this.lines = this.main;
    this.alt = null;
    this.x = 0; this.y = 0; this.wrapNext = false;
    this.attr = DEF;
    this.top = 0; this.bottom = this.rows - 1;
    this.modes = { appCursor: false, origin: false, wrap: true, cursor: true, paste: false, insert: false, appKeypad: false };
    this.charsets = ['B', 'B']; this.gl = 0;
    this.saved = null;
    this.tabs = this.#defaultTabs();
    this.state = 0; this.seq = '';
    this.pendingSb = [];
    this.#rebuildRows();
  }

  #defaultTabs() { const t = new Array(this.cols).fill(false); for (let i = 8; i < this.cols; i += 8) t[i] = true; return t; }

  #rebuildRows() {
    this.screenEl.textContent = '';
    this.rowEls = this.lines.map(() => { const d = document.createElement('div'); d.className = 'term-row'; this.screenEl.append(d); return d; });
    this.dirty = new Set(this.lines.map((_, i) => i));
    this.#schedule();
  }

  /** Size the grid to the element. Returns true if it changed. */
  fit() {
    const probe = document.createElement('span');
    probe.textContent = 'W'.repeat(20);
    probe.className = 'term-probe';
    this.screenEl.append(probe);
    const r = probe.getBoundingClientRect();
    probe.remove();
    const cw = r.width / 20 || 8;
    if (cw !== this.cellW) { // another font size: glyphs that needed fitting are measured again
      this.cellW = cw;
      this.glyphs = new Map();
      this.lines.forEach((_, i) => this.dirty.add(i));
      this.#schedule();
    }
    const ch = r.height || 17;
    const cs = getComputedStyle(this.view);
    const w = this.view.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = this.view.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const cols = Math.max(20, Math.min(500, Math.floor(w / cw)));
    const rows = Math.max(5, Math.min(300, Math.floor(h / ch)));
    if (cols === this.cols && rows === this.rows) return false;
    this.resize(cols, rows);
    return true;
  }

  resize(cols, rows) {
    const fix = (lines, isMain) => {
      for (const l of lines) {
        if (l.c.length > cols) { l.c.length = cols; l.a.length = cols; } else while (l.c.length < cols) { l.c.push(' '); l.a.push(DEF); }
      }
      while (lines.length > rows) {
        // Shrinking: drop lines from the top while the cursor is low, keeping them in scrollback
        if (this.y > 0 && (this.lines === lines)) { const gone = lines.shift(); if (isMain) this.pendingSb.push(gone); this.y--; } else lines.pop();
      }
      while (lines.length < rows) lines.push(blankLine(cols));
    };
    fix(this.main, true);
    if (this.alt) fix(this.alt, false);
    this.cols = cols; this.rows = rows;
    this.top = 0; this.bottom = rows - 1;
    this.x = Math.min(this.x, cols - 1); this.y = Math.min(this.y, rows - 1); this.wrapNext = false;
    this.tabs = this.#defaultTabs();
    this.#rebuildRows();
    this.onResize(cols, rows);
  }

  /* ── output ── */

  write(data) {
    const text = typeof data === 'string' ? data : this.decoder.decode(data, { stream: true });
    for (const ch of text) this.#feed(ch);
    this.#schedule();
  }

  #feed(ch) {
    const code = ch.codePointAt(0);
    switch (this.state) {
      case 0: // ground
        if (code === 0x1b) { this.state = 1; return; }
        if (code < 0x20 || code === 0x7f) return this.#control(code);
        return this.#print(ch, code);
      case 1: // after ESC
        return this.#escape(ch);
      case 2: // CSI: parameters, then a final byte
        if (code >= 0x40 && code <= 0x7e) { this.state = 0; this.#csi(this.seq, ch); return; }
        if (code === 0x1b) { this.state = 1; return; }
        if (code < 0x20) return this.#control(code);
        if (this.seq.length < 64) this.seq += ch; else this.state = 0;
        return undefined;
      case 3: // OSC: until BEL or ESC \
        if (code === 7) { this.state = 0; this.#osc(this.seq); return; }
        if (code === 0x1b) { this.state = 4; return; }
        if (this.seq.length < 4096) this.seq += ch;
        return undefined;
      case 4: // ESC inside OSC (the start of ESC \)
        this.state = 0;
        this.#osc(this.seq);
        if (ch !== '\\') this.#escape(ch);
        return undefined;
      case 5: // DCS / APC / PM / SOS: ignored until ESC \ or BEL
        if (code === 0x1b) { this.state = 6; return; }
        if (code === 7) this.state = 0;
        return undefined;
      case 6:
        this.state = ch === '\\' ? 0 : 5;
        return undefined;
      case 7: // ESC ( x: which character set G0 / G1 is
        this.charsets[this.seq === ')' ? 1 : this.seq === '(' ? 0 : 2] = ch;
        this.state = 0;
        return undefined;
      case 8: // ESC # x
        this.state = 0;
        if (ch === '8') for (let y = 0; y < this.rows; y++) { this.lines[y] = { c: new Array(this.cols).fill('E'), a: new Array(this.cols).fill(DEF), wrapped: false }; this.dirty.add(y); }
        return undefined;
      default:
        this.state = 0;
        return undefined;
    }
  }

  #control(code) {
    switch (code) {
      case 7: return undefined; // bell
      case 8: if (this.x > 0) { this.x = Math.min(this.x, this.cols - 1) - (this.wrapNext ? 0 : 1); } this.wrapNext = false; return undefined;
      case 9: this.#tab(1); return undefined;
      case 10: case 11: case 12: this.#lineFeed(); return undefined;
      case 13: this.x = 0; this.wrapNext = false; return undefined;
      case 14: this.gl = 1; return undefined;
      case 15: this.gl = 0; return undefined;
      default: return undefined;
    }
  }

  #escape(ch) {
    this.state = 0;
    switch (ch) {
      case '[': this.state = 2; this.seq = ''; return;
      case ']': this.state = 3; this.seq = ''; return;
      case 'P': case 'X': case '^': case '_': this.state = 5; return;
      case '(': case ')': case '*': case '+': this.state = 7; this.seq = ch; return;
      case '#': this.state = 8; return;
      case '7': this.#save(); return;
      case '8': this.#restore(); return;
      case 'D': this.#lineFeed(); return;
      case 'E': this.x = 0; this.#lineFeed(); return;
      case 'M': this.#reverseIndex(); return;
      case 'H': this.tabs[Math.min(this.x, this.cols - 1)] = true; return;
      case 'c': this.reset(); return;
      case '=': this.modes.appKeypad = true; return;
      case '>': this.modes.appKeypad = false; return;
      case '\\': return;
      default: return;
    }
  }

  #print(ch, code) {
    if (isCombining(code)) {
      const px = this.wrapNext ? this.x : this.x - 1;
      if (px >= 0) { const l = this.lines[this.y]; l.c[px] += ch; this.dirty.add(this.y); }
      return;
    }
    const set = this.charsets[this.gl];
    if (set === '0' && LINES[ch]) ch = LINES[ch];
    const w = isWide(code) ? 2 : 1;
    if (this.wrapNext && this.modes.wrap) {
      this.lines[this.y].wrapped = true;
      this.x = 0;
      this.#lineFeed();
    }
    this.wrapNext = false;
    if (w === 2 && this.x === this.cols - 1) { // no room for a wide character: wrap first
      if (this.modes.wrap) { this.#put(this.x, ' '); this.lines[this.y].wrapped = true; this.x = 0; this.#lineFeed(); } else return;
    }
    const l = this.lines[this.y];
    if (this.modes.insert) {
      l.c.splice(this.x, 0, ...(w === 2 ? [' ', ' '] : [' '])); l.a.splice(this.x, 0, ...(w === 2 ? [DEF, DEF] : [DEF]));
      l.c.length = this.cols; l.a.length = this.cols;
    }
    this.#put(this.x, ch);
    if (w === 2) this.#put(this.x + 1, '');
    this.dirty.add(this.y);
    this.x += w;
    if (this.x >= this.cols) { this.x = this.cols - 1; this.wrapNext = this.modes.wrap; }
  }

  #put(x, ch) {
    const l = this.lines[this.y];
    // Overwriting half of a wide character clears the other half
    if (l.c[x] === '' && x > 0) l.c[x - 1] = ' ';
    if (x + 1 < this.cols && l.c[x + 1] === '' && ch !== '') l.c[x + 1] = ' ';
    l.c[x] = ch;
    l.a[x] = this.attr;
  }

  #blankAttr() { return this.attr.bg == null ? DEF : (this.blankCache && this.blankCache.bg === this.attr.bg ? this.blankCache : (this.blankCache = Object.freeze({ fg: null, bg: this.attr.bg, f: 0 }))); }

  #lineFeed() {
    if (this.y === this.bottom) this.#scrollUp(1);
    else if (this.y < this.rows - 1) this.y++;
  }

  #reverseIndex() {
    if (this.y === this.top) this.#scrollDown(1);
    else if (this.y > 0) this.y--;
    this.wrapNext = false;
  }

  #scrollUp(n) {
    n = Math.min(n, this.bottom - this.top + 1);
    const a = this.#blankAttr();
    for (let i = 0; i < n; i++) {
      const [gone] = this.lines.splice(this.top, 1);
      if (this.top === 0 && this.lines === this.main) this.pendingSb.push(gone);
      this.lines.splice(this.bottom, 0, blankLine(this.cols, a));
    }
    for (let y = this.top; y <= this.bottom; y++) this.dirty.add(y);
  }

  #scrollDown(n) {
    n = Math.min(n, this.bottom - this.top + 1);
    const a = this.#blankAttr();
    for (let i = 0; i < n; i++) {
      this.lines.splice(this.bottom, 1);
      this.lines.splice(this.top, 0, blankLine(this.cols, a));
    }
    for (let y = this.top; y <= this.bottom; y++) this.dirty.add(y);
  }

  #tab(n) {
    for (let i = 0; i < n; i++) {
      let x = this.x + 1;
      while (x < this.cols - 1 && !this.tabs[x]) x++;
      this.x = Math.min(x, this.cols - 1);
    }
    this.wrapNext = false;
  }

  #save() { this.saved = { x: this.x, y: this.y, attr: this.attr, origin: this.modes.origin, wrapNext: this.wrapNext, charsets: this.charsets.slice(), gl: this.gl }; }
  #restore() {
    const s = this.saved || { x: 0, y: 0, attr: DEF, origin: false, wrapNext: false, charsets: ['B', 'B'], gl: 0 };
    Object.assign(this, { x: Math.min(s.x, this.cols - 1), y: Math.min(s.y, this.rows - 1), attr: s.attr, wrapNext: s.wrapNext, charsets: s.charsets.slice(), gl: s.gl });
    this.modes.origin = s.origin;
  }

  #erase(y, from, to) {
    const l = this.lines[y];
    const a = this.#blankAttr();
    for (let x = Math.max(0, from); x < Math.min(this.cols, to); x++) { l.c[x] = ' '; l.a[x] = a; }
    if (to >= this.cols) l.wrapped = false;
    this.dirty.add(y);
  }

  #goto(x, y) {
    const top = this.modes.origin ? this.top : 0;
    const bottom = this.modes.origin ? this.bottom : this.rows - 1;
    this.x = Math.max(0, Math.min(this.cols - 1, x));
    this.y = Math.max(top, Math.min(bottom, y + top));
    this.wrapNext = false;
  }

  #csi(seq, final) {
    const priv = /^[?>=<]/.test(seq) ? seq[0] : '';
    const inter = (/[ -/]+$/.exec(seq) || [''])[0];
    const body = seq.slice(priv.length, seq.length - inter.length);
    const groups = body.split(';');
    const ps = groups.map((g) => { const n = parseInt(g, 10); return Number.isNaN(n) ? null : n; });
    const p = (i, d = 1) => (ps[i] == null || ps[i] === 0 ? d : ps[i]);
    const p0 = (i) => ps[i] || 0;
    if (inter) return undefined; // cursor shape (CSI q with a space) and friends: nothing to do
    if (priv === '?' && (final === 'h' || final === 'l')) return ps.forEach((m) => this.#privateMode(m, final === 'h'));
    if (priv === '>' || priv === '=') {
      if (final === 'c' && priv === '>') this.onData('\x1b[>0;276;0c');
      return undefined;
    }
    const { x, y } = this;
    switch (final) {
      case '@': { const l = this.lines[y]; const n = Math.min(p(0), this.cols - x); l.c.splice(x, 0, ...new Array(n).fill(' ')); l.a.splice(x, 0, ...new Array(n).fill(this.#blankAttr())); l.c.length = this.cols; l.a.length = this.cols; this.dirty.add(y); break; }
      case 'A': this.y = Math.max(y >= this.top ? this.top : 0, y - p(0)); this.wrapNext = false; break;
      case 'B': this.y = Math.min(y <= this.bottom ? this.bottom : this.rows - 1, y + p(0)); this.wrapNext = false; break;
      case 'C': case 'a': this.x = Math.min(this.cols - 1, x + p(0)); this.wrapNext = false; break;
      case 'D': this.x = Math.max(0, Math.min(x, this.cols - 1) - p(0)); this.wrapNext = false; break;
      case 'E': this.y = Math.min(this.bottom, y + p(0)); this.x = 0; this.wrapNext = false; break;
      case 'F': this.y = Math.max(this.top, y - p(0)); this.x = 0; this.wrapNext = false; break;
      case 'G': case '`': this.x = Math.min(this.cols - 1, p(0) - 1); this.wrapNext = false; break;
      case 'H': case 'f': this.#goto(p(1) - 1, p(0) - 1); break;
      case 'I': this.#tab(p(0)); break;
      case 'Z': for (let i = 0; i < p(0); i++) { let nx = this.x - 1; while (nx > 0 && !this.tabs[nx]) nx--; this.x = Math.max(0, nx); } break;
      case 'J': {
        const m = p0(0);
        if (m === 0) { this.#erase(y, x, this.cols); for (let r = y + 1; r < this.rows; r++) this.#erase(r, 0, this.cols); }
        else if (m === 1) { for (let r = 0; r < y; r++) this.#erase(r, 0, this.cols); this.#erase(y, 0, x + 1); }
        else if (m === 2) for (let r = 0; r < this.rows; r++) this.#erase(r, 0, this.cols);
        else if (m === 3) { this.pendingSb = []; this.sbEl.textContent = ''; }
        break;
      }
      case 'K': { const m = p0(0); if (m === 0) this.#erase(y, x, this.cols); else if (m === 1) this.#erase(y, 0, x + 1); else this.#erase(y, 0, this.cols); break; }
      case 'L': case 'M': {
        if (y < this.top || y > this.bottom) break;
        const n = Math.min(p(0), this.bottom - y + 1);
        const a = this.#blankAttr();
        for (let i = 0; i < n; i++) {
          if (final === 'L') { this.lines.splice(this.bottom, 1); this.lines.splice(y, 0, blankLine(this.cols, a)); }
          else { this.lines.splice(y, 1); this.lines.splice(this.bottom, 0, blankLine(this.cols, a)); }
        }
        for (let r = y; r <= this.bottom; r++) this.dirty.add(r);
        this.x = 0; this.wrapNext = false;
        break;
      }
      case 'P': { const l = this.lines[y]; const n = Math.min(p(0), this.cols - x); l.c.splice(x, n); l.a.splice(x, n); const a = this.#blankAttr(); while (l.c.length < this.cols) { l.c.push(' '); l.a.push(a); } this.dirty.add(y); break; }
      case 'S': this.#scrollUp(p(0)); break;
      case 'T': this.#scrollDown(p(0)); break;
      case 'X': this.#erase(y, x, x + p(0)); break;
      case 'b': { const l = this.lines[y]; const prev = x > 0 ? l.c[x - 1] : ' '; for (let i = 0; i < Math.min(p(0), 1000); i++) this.#print(prev, prev.codePointAt(0) || 32); break; }
      case 'c': if (!priv) this.onData('\x1b[?1;2c'); break;
      case 'd': this.#goto(this.x, p(0) - 1 - (this.modes.origin ? this.top : 0)); break;
      case 'e': this.y = Math.min(this.rows - 1, y + p(0)); this.wrapNext = false; break;
      case 'g': if (p0(0) === 3) this.tabs.fill(false); else if (p0(0) === 0) this.tabs[x] = false; break;
      case 'h': case 'l': if (ps.includes(4)) this.modes.insert = final === 'h'; break;
      case 'm': this.#sgr(groups); break;
      case 'n':
        if (p0(0) === 5) this.onData('\x1b[0n');
        else if (p0(0) === 6) this.onData(`\x1b[${this.y + 1 - (this.modes.origin ? this.top : 0)};${Math.min(this.x, this.cols - 1) + 1}R`);
        break;
      case 'r': {
        const top = p(0) - 1;
        const bottom = (ps[1] ? ps[1] : this.rows) - 1;
        if (top < bottom && bottom < this.rows) { this.top = top; this.bottom = bottom; this.#goto(0, 0); }
        break;
      }
      case 's': if (!priv) this.#save(); break;
      case 'u': if (!priv) this.#restore(); break;
      default: break;
    }
    return undefined;
  }

  #privateMode(m, on) {
    switch (m) {
      case 1: this.modes.appCursor = on; break;
      case 6: this.modes.origin = on; this.#goto(0, 0); break;
      case 7: this.modes.wrap = on; break;
      case 25: this.modes.cursor = on; this.dirty.add(this.y); break;
      case 47: case 1047: this.#altScreen(on, false); break;
      case 1048: if (on) this.#save(); else this.#restore(); break;
      case 1049: if (on) { this.#save(); this.#altScreen(true, true); } else { this.#altScreen(false); this.#restore(); } break;
      case 2004: this.modes.paste = on; break;
      default: break; // mouse reporting and the rest: not supported, so not claimed
    }
  }

  #altScreen(on, clear) {
    if (on) {
      if (!this.alt || clear) this.alt = Array.from({ length: this.rows }, () => blankLine(this.cols));
      this.lines = this.alt;
    } else {
      this.lines = this.main;
    }
    this.view.classList.toggle('alt', on);
    this.top = 0; this.bottom = this.rows - 1;
    for (let y = 0; y < this.rows; y++) this.dirty.add(y);
  }

  #sgr(groups) {
    const a = { fg: this.attr.fg, bg: this.attr.bg, f: this.attr.f };
    // Colons (38:2::r:g:b) and semicolons (38;2;r;g;b) both appear in the wild
    const list = [];
    for (const g of groups) {
      if (g.includes(':')) list.push(g.split(':').map((n) => (n === '' ? null : Number(n))));
      else list.push(g === '' ? 0 : Number(g));
    }
    const color = (sub, i) => { // returns [colour, how many extra params were used]
      if (Array.isArray(sub)) {
        if (sub[1] === 5) return [PALETTE[(sub[2] || 0) & 255], 0];
        if (sub[1] === 2) { const v = sub.length >= 6 ? sub.slice(3, 6) : sub.slice(2, 5); return [`rgb(${v.map((n) => Math.max(0, Math.min(255, n || 0))).join(',')})`, 0]; }
        return [null, 0];
      }
      if (list[i + 1] === 5) return [PALETTE[(list[i + 2] || 0) & 255], 2];
      if (list[i + 1] === 2) return [`rgb(${[list[i + 2], list[i + 3], list[i + 4]].map((n) => Math.max(0, Math.min(255, n || 0))).join(',')})`, 4];
      return [null, 0];
    };
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      const n = Array.isArray(v) ? v[0] : v;
      if (n === 0) { a.fg = null; a.bg = null; a.f = 0; }
      else if (n === 1) a.f |= BOLD;
      else if (n === 2) a.f |= DIM;
      else if (n === 3) a.f |= ITALIC;
      else if (n === 4) a.f = (Array.isArray(v) && v[1] === 0) ? a.f & ~UNDER : a.f | UNDER;
      else if (n === 7) a.f |= INVERSE;
      else if (n === 8) a.f |= HIDDEN;
      else if (n === 9) a.f |= STRIKE;
      else if (n === 21 || n === 24) a.f &= ~UNDER;
      else if (n === 22) a.f &= ~(BOLD | DIM);
      else if (n === 23) a.f &= ~ITALIC;
      else if (n === 27) a.f &= ~INVERSE;
      else if (n === 28) a.f &= ~HIDDEN;
      else if (n === 29) a.f &= ~STRIKE;
      else if (n >= 30 && n <= 37) a.fg = n - 30;
      else if (n === 38) { const [c, used] = color(v, i); if (c) a.fg = c; i += used; }
      else if (n === 39) a.fg = null;
      else if (n >= 40 && n <= 47) a.bg = n - 40;
      else if (n === 48) { const [c, used] = color(v, i); if (c) a.bg = c; i += used; }
      else if (n === 49) a.bg = null;
      else if (n >= 90 && n <= 97) a.fg = n - 90 + 8;
      else if (n >= 100 && n <= 107) a.bg = n - 100 + 8;
    }
    this.attr = a.fg == null && a.bg == null && !a.f ? DEF : Object.freeze(a);
  }

  #osc(s) {
    const i = s.indexOf(';');
    const n = s.slice(0, i);
    if (n === '0' || n === '2') this.onTitle(s.slice(i + 1).slice(0, 200));
  }

  /* ── drawing ── */

  #schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.#render(); });
  }

  #render() {
    const stick = this.view.scrollTop + this.view.clientHeight >= this.view.scrollHeight - 4;
    if (this.pendingSb.length) {
      const keep = this.pendingSb.slice(-SCROLLBACK);
      this.pendingSb = [];
      const frag = document.createDocumentFragment();
      for (const l of keep) { const d = document.createElement('div'); d.className = 'term-row'; this.#paint(d, l, -1); frag.append(d); }
      this.sbEl.append(frag);
      let extra = this.sbEl.childElementCount - SCROLLBACK;
      while (extra-- > 0) this.sbEl.firstElementChild.remove();
    }
    const cur = this.modes.cursor ? `${Math.min(this.x, this.cols - 1)},${this.y}` : '';
    if (cur !== this.lastCursor) {
      if (this.lastCursorY != null) this.dirty.add(this.lastCursorY);
      this.dirty.add(this.y);
      this.lastCursor = cur;
      this.lastCursorY = this.y;
    }
    for (const y of this.dirty) if (this.rowEls[y] && this.lines[y]) this.#paint(this.rowEls[y], this.lines[y], this.modes.cursor && y === this.y ? Math.min(this.x, this.cols - 1) : -1);
    this.dirty.clear();
    if (stick) this.view.scrollTop = this.view.scrollHeight;
  }

  /** How wide a character really draws, or 0 if it fills its cells exactly. Characters the terminal font
   *  doesn't have (braille progress bars, some symbols) come from another font with its own width. */
  #misfit(ch, cells) {
    if (!this.cellW || (ch.length === 1 && ch >= ' ' && ch <= '~')) return 0;
    let w = this.glyphs.get(ch);
    if (w == null) {
      const probe = document.createElement('span');
      probe.className = 'term-probe';
      probe.textContent = ch.repeat(10);
      this.screenEl.append(probe);
      w = probe.getBoundingClientRect().width / 10;
      probe.remove();
      if (!w) return 0; // not on screen, or draws nothing
      if (Math.abs(w - cells * this.cellW) < 0.05) w = 0;
      if (this.glyphs.size > 5000) this.glyphs.clear();
      this.glyphs.set(ch, w);
    }
    return w;
  }

  /** Squeezes (or stretches) text into exactly the cells it has, so the rest of the line stays in its columns. */
  #fitted(s, cells, w) {
    const inner = document.createElement('span');
    inner.textContent = s.textContent;
    inner.style.transform = `scaleX(${this.cellW / w})`;
    s.textContent = '';
    s.append(inner);
    s.classList.add('fit');
    s.style.width = `${cells * this.cellW}px`;
    return s;
  }

  #paint(el, line, cursorX) {
    const frag = document.createDocumentFragment();
    let run = '';
    let runAttr = null;
    let runW = 0; // how wide each cell's worth of the run draws, or 0 when it needs no fitting
    let runCells = 0;
    const flush = () => {
      if (!run) return;
      if (runW) frag.append(this.#fitted(this.#span(run, runAttr), runCells, runW));
      else frag.append(runAttr === DEF ? document.createTextNode(run) : this.#span(run, runAttr));
      run = '';
      runCells = 0;
    };
    for (let x = 0; x < line.c.length; x++) {
      const ch = line.c[x];
      if (ch === '') continue;
      const a = line.a[x];
      const cells = line.c[x + 1] === '' ? 2 : 1;
      const w = this.#misfit(ch, cells) / cells;
      if (x === cursorX) {
        flush();
        const s = this.#span(ch, a);
        if (w) this.#fitted(s, cells, w);
        s.classList.add('cur');
        frag.append(s);
        runAttr = null;
        continue;
      }
      if (a !== runAttr || w !== runW) { flush(); runAttr = a; runW = w; }
      run += ch;
      runCells += cells;
    }
    flush();
    el.textContent = '';
    el.append(frag);
  }

  #span(text, a) {
    const s = document.createElement('span');
    s.textContent = text;
    if (!a || a === DEF) return s;
    let fg = a.fg;
    let bg = a.bg;
    if ((a.f & BOLD) && typeof fg === 'number' && fg < 8) fg += 8;
    let fgc = fg == null ? null : typeof fg === 'number' ? PALETTE[fg] : fg;
    let bgc = bg == null ? null : typeof bg === 'number' ? PALETTE[bg] : bg;
    if (a.f & INVERSE) { const t = fgc || FG; fgc = bgc || BG; bgc = t; }
    if (a.f & HIDDEN) fgc = 'transparent';
    if (fgc) s.style.color = fgc;
    if (bgc) s.style.backgroundColor = bgc;
    const cls = [];
    if (a.f & BOLD) cls.push('b');
    if (a.f & DIM) cls.push('d');
    if (a.f & ITALIC) cls.push('i');
    if (a.f & UNDER) cls.push('u');
    if (a.f & STRIKE) cls.push('s');
    if (cls.length) s.className = cls.join(' ');
    return s;
  }

  /** The visible screen as plain text (for tests and copying). */
  text() { return this.lines.map((l) => l.c.join('').replace(/\s+$/, '')).join('\n'); }

  /** The text selected in the terminal, with each line's trailing padding taken off, or '' when nothing is. */
  selectedText() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
    const r = sel.getRangeAt(0);
    if (!this.view.contains(r.commonAncestorContainer)) return '';
    return sel.toString().split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
  }

  /** What Copy takes: the selection, or else the whole screen (trailing blank lines left out). */
  copyText() {
    return this.selectedText() || this.text().replace(/\n+$/, '');
  }

  /* ── input ── */

  focus() { this.input.focus({ preventScroll: true }); }

  /** Sends text as if typed. Pastes are marked so editors don't auto-indent them. */
  paste(text) {
    const t = text.replace(/\r?\n/g, '\r');
    this.onData(this.modes.paste ? `\x1b[200~${t.replace(/\x1b\[20[01]~/g, '')}\x1b[201~` : t);
  }

  /** What a key press sends, or null to let the browser type it. */
  keySeq(e) {
    const app = this.modes.appCursor;
    const mod = (e.shiftKey ? 1 : 0) + (e.altKey ? 2 : 0) + (e.ctrlKey ? 4 : 0);
    const arrow = (c) => (mod ? `\x1b[1;${mod + 1}${c}` : app ? `\x1bO${c}` : `\x1b[${c}`);
    const tilde = (n) => (mod ? `\x1b[${n};${mod + 1}~` : `\x1b[${n}~`);
    switch (e.key) {
      case 'Enter': return e.altKey ? '\x1b\r' : '\r';
      case 'Backspace': return e.ctrlKey ? '\x08' : e.altKey ? '\x1b\x7f' : '\x7f';
      case 'Tab': return e.shiftKey ? '\x1b[Z' : '\t';
      case 'Escape': return '\x1b';
      case 'ArrowUp': return arrow('A');
      case 'ArrowDown': return arrow('B');
      case 'ArrowRight': return arrow('C');
      case 'ArrowLeft': return arrow('D');
      case 'Home': return mod ? `\x1b[1;${mod + 1}H` : app ? '\x1bOH' : '\x1b[H';
      case 'End': return mod ? `\x1b[1;${mod + 1}F` : app ? '\x1bOF' : '\x1b[F';
      case 'Insert': return tilde(2);
      case 'Delete': return tilde(3);
      case 'PageUp': return tilde(5);
      case 'PageDown': return tilde(6);
      case 'F1': return mod ? `\x1b[1;${mod + 1}P` : '\x1bOP';
      case 'F2': return mod ? `\x1b[1;${mod + 1}Q` : '\x1bOQ';
      case 'F3': return mod ? `\x1b[1;${mod + 1}R` : '\x1bOR';
      case 'F4': return mod ? `\x1b[1;${mod + 1}S` : '\x1bOS';
      case 'F5': return tilde(15);
      case 'F6': return tilde(17);
      case 'F7': return tilde(18);
      case 'F8': return tilde(19);
      case 'F9': return tilde(20);
      case 'F10': return tilde(21);
      case 'F11': return tilde(23);
      case 'F12': return tilde(24);
      default: break;
    }
    if (e.key.length === 1 && e.ctrlKey && !e.altKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k >= 'a' && k <= 'z') return String.fromCharCode(k.charCodeAt(0) - 96);
      const map = { '@': '\x00', ' ': '\x00', '2': '\x00', '[': '\x1b', '3': '\x1b', '\\': '\x1c', '4': '\x1c', ']': '\x1d', '5': '\x1d', '^': '\x1e', '6': '\x1e', '_': '\x1f', '-': '\x1f', '7': '\x1f', '/': '\x1f', '8': '\x7f', '?': '\x7f' };
      if (map[e.key] != null) return map[e.key];
    }
    if (e.key.length === 1 && e.altKey && !e.ctrlKey && !e.metaKey) return `\x1b${e.key}`;
    return null;
  }

  /** The on-screen Ctrl key (phones have none): the next letter typed is sent as Ctrl+letter. */
  armCtrl(on) { this.ctrl = on; this.onCtrl && this.onCtrl(on); }

  #typed(text) {
    if (!text) return;
    if (this.ctrl && text.length === 1) {
      const seq = this.keySeq({ key: text, ctrlKey: true, altKey: false, metaKey: false, shiftKey: false });
      this.armCtrl(false);
      if (seq) return this.onData(seq);
    }
    this.onData(text.replace(/\r?\n/g, '\r'));
    return undefined;
  }

  #listen() {
    const inp = this.input;
    let composing = false;
    inp.addEventListener('compositionstart', () => { composing = true; });
    inp.addEventListener('compositionend', () => { composing = false; this.#typed(inp.value); inp.value = ''; });
    inp.addEventListener('keydown', (e) => {
      if (e.isComposing || composing || e.metaKey) return; // Cmd+C / Cmd+V stay the browser's
      if (e.ctrlKey && e.shiftKey && (e.key === 'C' || e.key === 'V' || e.key === 'c' || e.key === 'v')) return; // copy / paste on Linux and Windows
      if (this.ctrl && e.key.length === 1) { e.preventDefault(); this.#typed(e.key); return; }
      const seq = this.keySeq(e);
      if (seq == null) return;
      e.preventDefault();
      this.view.scrollTop = this.view.scrollHeight;
      this.onData(seq);
    });
    inp.addEventListener('input', () => {
      if (composing) return;
      const v = inp.value;
      inp.value = '';
      this.#typed(v);
    });
    inp.addEventListener('paste', (e) => {
      e.preventDefault();
      const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      if (t) this.paste(t);
    });
    inp.addEventListener('focus', () => { this.el.classList.add('focused'); this.dirty.add(this.y); this.#schedule(); });
    inp.addEventListener('blur', () => { this.el.classList.remove('focused'); });
    // A click focuses the terminal, unless it ends a text selection (to copy)
    const selecting = () => !!this.selectedText();
    this.view.addEventListener('mouseup', () => { if (!selecting()) this.focus(); });
    // Phones: a long press selects text; the selection settles just after the finger lifts, so look then
    this.view.addEventListener('touchend', () => { setTimeout(() => { if (!selecting()) this.focus(); }, 350); });
    // While text is selected the view has the focus (not the hidden input), so keys land here.
    // Ctrl+C, Ctrl+Shift+C or Cmd+C copy it, like other terminals; any other key goes to the shell as usual.
    this.view.tabIndex = -1;
    this.view.addEventListener('copy', (e) => {
      const t = this.selectedText();
      if (!t || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', t);
      this.onCopy && this.onCopy(t);
    });
    this.view.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'c' && selecting()) {
        // Ctrl+Shift+C would open the browser's inspector in some browsers, so copy here instead
        if (e.ctrlKey && e.shiftKey) { e.preventDefault(); this.onCopyKey && this.onCopyKey(this.selectedText()); }
        return; // Ctrl+C / Cmd+C: the browser copies, and the 'copy' listener above cleans it up
      }
      if ((e.ctrlKey || e.metaKey) && k === 'v') { this.focus(); return; } // the paste lands in the input, which sends it
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      getSelection().removeAllRanges();
      this.focus();
      const seq = this.keySeq(e);
      if (seq != null) { e.preventDefault(); this.onData(seq); } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { e.preventDefault(); this.#typed(e.key); }
    });
    this.view.addEventListener('paste', (e) => {
      e.preventDefault();
      const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      if (t) this.paste(t);
      this.focus();
    });
  }
}
