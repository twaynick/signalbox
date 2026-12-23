// Subtitles for the web player and the TV, always as WebVTT.
// Two kinds: text tracks inside the video file (SRT, ASS, mov_text, WebVTT), converted by ffmpeg,
// and subtitle files next to the video (Movie (2024).en.srt, Movie (2024).en.forced.srt, …), the way
// Bazarr, Radarr and Sonarr save them. Picture subtitles (PGS, VobSub) stay pictures: src/picsubs.js takes them out.
// Converted tracks are kept in the config folder, so each one is made once.

import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import * as picsubs from './picsubs.js';
import * as store from './store.js';
import * as transcode from './transcode.js';
import { UpstreamError } from './util.js';

const SIDE_EXTS = new Set(['.srt', '.vtt', '.ass', '.ssa']);
const MAX_SIDE = 10 * 1024 * 1024; // a subtitle file bigger than this isn't one
export const CACHE_MAX = 600 * 1024 * 1024; // picture subtitles take around 5 to 30 MB a film, text ones next to nothing
const cacheDir = () => join(store.configDir, 'cache', 'subs');

// ISO 639-1 → 639-2 (what Roku wants), for the languages people actually have
const TO3 = { en: 'eng', es: 'spa', fr: 'fre', de: 'ger', it: 'ita', pt: 'por', nl: 'dut', sv: 'swe', no: 'nor', nb: 'nob', da: 'dan', fi: 'fin', pl: 'pol', cs: 'cze', ru: 'rus', uk: 'ukr', el: 'gre', tr: 'tur', ar: 'ara', he: 'heb', hi: 'hin', ja: 'jpn', ko: 'kor', zh: 'chi', th: 'tha', vi: 'vie', id: 'ind', hu: 'hun', ro: 'rum', bg: 'bul', hr: 'hrv', sr: 'srp' };
const LANG_WORDS = { english: 'eng', spanish: 'spa', french: 'fre', german: 'ger', italian: 'ita', portuguese: 'por', dutch: 'dut', japanese: 'jpn', korean: 'kor', chinese: 'chi', russian: 'rus' };

/** A three-letter language code (or 'und'). */
export function lang3(code) {
  const c = String(code || '').toLowerCase().split(/[-_]/)[0];
  if (/^[a-z]{3}$/.test(c)) return ({ fra: 'fre', deu: 'ger', zho: 'chi', nld: 'dut', ces: 'cze', ell: 'gre', ron: 'rum' })[c] || c;
  return TO3[c] || LANG_WORDS[c] || 'und';
}

function langName(c3) {
  if (c3 === 'und') return '';
  const two = Object.entries(TO3).find(([, v]) => v === c3);
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(two ? two[0] : c3) || c3; } catch { return c3; }
}

const label = (c3, { forced, sdh, title, picture }, n) => {
  const base = langName(c3) || (title && title.length < 40 ? title : '') || `Subtitles ${n}`;
  return [base, forced ? 'Forced' : '', sdh ? 'SDH' : '', picture ? 'Picture' : ''].filter(Boolean).join(' · ');
};

/** Subtitle files next to a video: same name, then optional parts like .en, .forced, .sdh, .cc, .hi */
function sidecars(file) {
  const dir = dirname(file.path);
  const stem = basename(file.path, extname(file.path));
  let names = [];
  try { names = readdirSync(dir); } catch { return []; }
  return names
    .filter((n) => SIDE_EXTS.has(extname(n).toLowerCase()) && n.startsWith(`${stem}.`) && !n.includes('/'))
    .sort()
    .map((n) => {
      const parts = n.slice(stem.length + 1, -extname(n).length).toLowerCase().split('.').filter(Boolean);
      const forced = parts.includes('forced');
      const sdh = parts.some((x) => ['sdh', 'cc', 'hi'].includes(x));
      const code = parts.find((x) => /^[a-z]{2,3}(-[a-z]{2})?$/.test(x) && !['cc', 'hi', 'sdh'].includes(x)) || parts.find((x) => LANG_WORDS[x]);
      return { path: join(dir, n), ext: extname(n).toLowerCase(), language: lang3(code), forced, sdh };
    })
    .filter((s) => { try { const st = statSync(s.path); return st.isFile() && st.size <= MAX_SIDE; } catch { return false; } });
}

/** Every subtitle track for a file: [{ id, language (3 letters), label, forced, sdh, source, picture? }].
 *  Picture ones come last, so a player looking for a language finds a text track first. */
export async function tracks(file, probe) {
  const p = probe || await transcode.probe(file);
  const out = [];
  let n = 1;
  for (const s of p.subs || []) {
    if (!s.text) continue;
    const c3 = lang3(s.language);
    out.push({ id: `e${s.n}`, language: c3, label: label(c3, s, n++), forced: s.forced, sdh: s.sdh || /sdh|hearing/i.test(s.title), source: 'file' });
  }
  sidecars(file).forEach((s, i) => {
    out.push({ id: `x${i}`, language: s.language, label: label(s.language, s, n++), forced: s.forced, sdh: s.sdh, source: 'sidecar' });
  });
  for (const s of p.subs || []) {
    if (!picsubs.CODECS[s.codec]) continue;
    const c3 = lang3(s.language);
    const sdh = s.sdh || /sdh|hearing/i.test(s.title);
    const forced = s.forced || /\bforced\b/i.test(s.title);
    let name = label(c3, { ...s, sdh, forced, picture: true }, n++);
    // Discs often have several in one language (the film, a commentary…): say which is which
    if (out.some((x) => x.label === name)) name += ` · ${s.title && s.title.toLowerCase() !== langName(c3).toLowerCase() ? s.title.slice(0, 30) : out.filter((x) => x.picture && x.language === c3).length + 1}`;
    out.push({ id: `e${s.n}`, language: c3, label: name, forced, sdh, source: 'file', picture: true });
  }
  return out;
}

async function pictureTrack(file, id) {
  const m = /^e(\d{1,3})$/.exec(String(id || ''));
  const p = m && await transcode.probe(file);
  const s = p && (p.subs || []).find((x) => x.n === Number(m[1]));
  if (!s || !picsubs.CODECS[s.codec]) throw new UpstreamError('Unknown subtitle track', 404);
  return { p, s };
}

/** A picture track's subtitles around `at` seconds (see picsubs.around) */
export async function pictures(file, id, at) {
  const { p, s } = await pictureTrack(file, id);
  if (!(await transcode.tools()).ffmpeg) throw new UpstreamError('ffmpeg isn\'t installed in this container', 501);
  return picsubs.around(cacheDir(), file, s, at, (p.video && p.video.dar) || 16 / 9, () => trimCache(cacheDir()));
}

/** One of those pictures, as PNG */
export async function picture(file, id, name) {
  const { s } = await pictureTrack(file, id);
  const b = picsubs.image(cacheDir(), file, s, name);
  if (!b) throw new UpstreamError('No such picture', 404);
  return b;
}

/* ---------- Making WebVTT ---------- */

const pad = (n, w = 2) => String(n).padStart(w, '0');
const vttTime = (sec) => {
  const ms = Math.max(0, Math.round(sec * 1000));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
};
const TIME = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/; // ffmpeg leaves the hours out under an hour
const toSec = (m) => Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;

/** Text that may be UTF-8 (with a BOM) or an old Windows code page. */
export function decodeText(buf) {
  let b = buf;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/** SRT (or loosely written VTT) → clean WebVTT. Tags other than <i>, <b>, <u> are dropped. */
export function srtToVtt(text) {
  const blocks = String(text).replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const cues = [];
  for (const b of blocks) {
    const lines = b.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, z] = lines[at].split('-->');
    const ma = TIME.exec(a);
    const mz = TIME.exec(z || '');
    if (!ma || !mz) continue;
    const body = lines.slice(at + 1).join('\n')
      .replace(/\{\\[^}]*\}/g, '') // ASS-style {\an8} left in some SRTs
      .replace(/<(?!\/?[ibu]>)[^>]*>/gi, '')
      .replace(/-->/g, '→')
      .trim();
    if (body) cues.push(`${vttTime(toSec(ma))} --> ${vttTime(toSec(mz))}\n${body}`);
  }
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

/** Moves every cue by `shift` seconds (for the web player's converted streams, which start partway in). */
export function shiftVtt(vtt, shift) {
  if (!shift) return vtt;
  return vtt.replace(/(\d{2}):(\d{2}):(\d{2})\.(\d{3})/g, (...m) => vttTime(Math.max(0, toSec(m) + shift)));
}

function trimCache(dir) {
  let files = [];
  try { files = readdirSync(dir).map((n) => { const st = statSync(join(dir, n)); return { p: join(dir, n), size: st.size, t: st.mtimeMs }; }); } catch { return; }
  let total = files.reduce((a, f) => a + f.size, 0);
  for (const f of files.sort((a, b) => a.t - b.t)) {
    if (total <= CACHE_MAX) break;
    try { rmSync(f.p); total -= f.size; } catch { /* fine */ }
  }
}

const making = new Map(); // cache path → promise

/** One track as WebVTT text. */
export async function vtt(file, id) {
  const m = /^([ex])(\d{1,3})$/.exec(String(id || ''));
  if (!m) throw new UpstreamError('Unknown subtitle track', 404);
  let src = null;
  if (m[1] === 'x') {
    src = sidecars(file)[Number(m[2])];
    if (!src) throw new UpstreamError('Unknown subtitle track', 404);
  } else {
    const p = await transcode.probe(file);
    const s = (p.subs || []).find((x) => x.n === Number(m[2]));
    if (!s || !s.text) throw new UpstreamError('Unknown subtitle track', 404);
  }
  // A sidecar that's already SRT or VTT is quick to convert; no need to keep a copy
  if (src && src.ext !== '.ass' && src.ext !== '.ssa') return srtToVtt(decodeText(readFileSync(src.path)));
  const stamp = src ? `${src.path}|${statSync(src.path).mtimeMs}` : `${file.path}|${file.mtime}|${id}`;
  const out = join(cacheDir(), `${createHash('sha1').update(stamp).digest('hex')}.vtt`);
  if (existsSync(out)) return readFileSync(out, 'utf8');
  if (!making.has(out)) {
    making.set(out, (async () => {
      mkdirSync(cacheDir(), { recursive: true });
      const tmp = `${out}.${process.pid}.tmp`;
      const args = src ? ['-i', src.path, '-f', 'webvtt', '-y', tmp] : ['-i', file.path, '-map', `0:s:${m[2]}`, '-f', 'webvtt', '-y', tmp];
      const r = await transcode.ffmpeg(args, 180000);
      if (!r.ok || !existsSync(tmp)) { try { rmSync(tmp); } catch { /* fine */ } throw new UpstreamError('Those subtitles couldn\'t be converted', 422); }
      // Run ffmpeg's output through the same cleaner, so styling tags never reach a player
      writeFileSync(tmp, srtToVtt(readFileSync(tmp, 'utf8')));
      renameSync(tmp, out);
      trimCache(cacheDir());
    })().finally(() => making.delete(out)));
  }
  await making.get(out);
  return readFileSync(out, 'utf8');
}
