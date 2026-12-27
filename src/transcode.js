// Converting video while it plays, for files a browser can't play as they are.
//
// SignalBox looks inside each file with ffprobe, then picks the lightest thing that works:
//   direct  — send the file as it is (most H.264/AAC files)
//   audio   — keep the video, convert only the audio to AAC stereo (DTS, TrueHD, Dolby Digital in Chrome…)
//   full    — convert the video to H.264 as well (XviD/AVI, 10-bit H.264, HEVC where the browser can't…)
// Converted video goes out as fragmented MP4. Seeking far ahead restarts ffmpeg at the new spot.
// Hardware encoding: VA-API (Intel/AMD), NVENC (NVIDIA) or Quick Sync (Intel), with software as the fallback.

import { spawn, execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { extname } from 'node:path';
import * as store from './store.js';
import { cached, num, pump, UpstreamError } from './util.js';

export const FFMPEG = process.env.SB_FFMPEG || 'ffmpeg';
const FFPROBE = process.env.SB_FFPROBE || 'ffprobe';
const DRI = process.env.SB_DRI_DEVICE || '/dev/dri/renderD128';
export const METHODS = ['software', 'vaapi', 'nvenc', 'qsv'];
export const HEIGHTS = [2160, 1080, 720, 480];
export const MBPS = { 2160: 20, 1080: 8, 720: 4, 480: 2 };

const run = (cmd, args, timeout = 20000, low = false, maxRead = 0) => new Promise((resolve) => {
  let stopPacing = () => {};
  const p = execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => { stopPacing(); resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), err }); });
  if (low) lowPriority(p.pid);
  if (maxRead && p.pid) stopPacing = pace(p, maxRead);
});

/** Keeps a program under this many bytes read a second, by pausing it whenever it's ahead (Linux says how much it
 *  has read). ffmpeg's own -readrate doesn't do: ffmpeg 9 is then never faster than about twice playing speed. */
function pace(p, maxRead) {
  const from = Date.now();
  let paused = false;
  const t = setInterval(() => {
    let read;
    try { read = Number(/rchar: (\d+)/.exec(readFileSync(`/proc/${p.pid}/io`, 'utf8'))[1]); } catch { read = 0; } // can't tell: let it run
    const ahead = read > ((Date.now() - from) / 1000) * maxRead;
    if (ahead !== paused) { paused = ahead; p.kill(ahead ? 'SIGSTOP' : 'SIGCONT'); }
  }, 25); // often: between two looks it reads as fast as the disk can
  return () => clearInterval(t);
}

/** Background work (previews, intros and credits) gets the CPU only when nothing else wants it. */
export function lowPriority(pid) {
  if (!pid) return;
  try { setPriority(pid, 19); } catch { /* not allowed here: runs at normal priority */ }
}

/** Runs ffmpeg with these arguments (subtitles and preview pictures use it too). low: lowest CPU priority.
 *  maxRead: how many bytes a second it may read at most. */
export const ffmpeg = (args, timeout = 120000, { low = false, maxRead = 0 } = {}) => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], timeout, low, maxRead);

/* ---------- What this machine can do ---------- */

export const tools = cached(10 * 60000, async () => {
  const v = await run(FFMPEG, ['-hide_banner', '-version'], 8000);
  if (!v.ok) return { ffmpeg: null, encoders: {}, filters: {}, dri: false };
  const [enc, fil] = await Promise.all([run(FFMPEG, ['-hide_banner', '-encoders'], 8000), run(FFMPEG, ['-hide_banner', '-filters'], 8000)]);
  const has = (txt, name) => new RegExp(`\\s${name}\\s`).test(txt);
  return {
    ffmpeg: (/ffmpeg version (\S+)/.exec(v.stdout) || [])[1] || 'unknown',
    encoders: { software: has(enc.stdout, 'libx264'), vaapi: has(enc.stdout, 'h264_vaapi'), nvenc: has(enc.stdout, 'h264_nvenc'), qsv: has(enc.stdout, 'h264_qsv') },
    filters: { zscale: has(fil.stdout, 'zscale'), tonemap: has(fil.stdout, 'tonemap'), scale_vaapi: has(fil.stdout, 'scale_vaapi') },
    dri: existsSync(DRI),
  };
});

// How big the fast-forward previews folder can get, in MB. Until one is chosen in Settings, it's SB_BIF_CACHE_MB or 2 GB.
export const PREVIEW_SIZES = [1, 2, 5, 10, 20, 50].map((gb) => gb * 1024);

export function settings() {
  const c = store.get().playback.convert || {};
  return {
    enabled: c.enabled !== false,
    method: METHODS.includes(c.method) ? c.method : 'software',
    maxHeight: HEIGHTS.includes(c.maxHeight) ? c.maxHeight : 1080,
    maxSessions: Math.max(1, Math.min(8, Math.floor(num(c.maxSessions, 2)) || 2)),
    previewsAhead: c.previewsAhead === true, // make the TV's fast-forward pictures for the whole library in quiet time (off unless turned on: otherwise made on first play)
    previewsMB: PREVIEW_SIZES.includes(c.previewsMB) ? c.previewsMB : Number(process.env.SB_BIF_CACHE_MB) || 2048,
    markers: c.markers !== false, // find intros and credits (for Skip intro, Skip credits and Up next)
  };
}

export function saveSettings(body) {
  const cur = settings();
  const next = {
    enabled: body.enabled === undefined ? cur.enabled : !!body.enabled,
    method: METHODS.includes(body.method) ? body.method : cur.method,
    maxHeight: HEIGHTS.includes(Number(body.maxHeight)) ? Number(body.maxHeight) : cur.maxHeight,
    maxSessions: body.maxSessions === undefined ? cur.maxSessions : Math.max(1, Math.min(8, Math.floor(num(body.maxSessions, 2)) || 2)),
    previewsAhead: body.previewsAhead === undefined ? cur.previewsAhead : !!body.previewsAhead,
    markers: body.markers === undefined ? cur.markers : !!body.markers,
  };
  // Only kept once it's changed here, so saving something else leaves SB_BIF_CACHE_MB in charge
  const mb = Number(body.previewsMB);
  const kept = (store.get().playback.convert || {}).previewsMB;
  if (PREVIEW_SIZES.includes(mb) && mb !== cur.previewsMB) next.previewsMB = mb;
  else if (kept) next.previewsMB = kept;
  store.get().playback.convert = next;
  store.saveNow();
  return settings();
}

/* ---------- What's inside a file ---------- */

/** Width over height as it's meant to be seen (DVD pictures are stored squeezed) */
function shape(v) {
  const d = /^(\d+):(\d+)$/.exec(v.display_aspect_ratio || '');
  const n = d && Number(d[1]) && Number(d[2]) ? Number(d[1]) / Number(d[2]) : num(v.width) / (num(v.height) || 1);
  return n > 0.2 && n < 10 ? n : 16 / 9;
}

const probes = new Map(); // "path|mtime" → result (kept for the last 300 files)

export async function probe(file) {
  const key = `${file.path}|${file.mtime}`;
  if (probes.has(key)) return probes.get(key);
  const r = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file.path], 30000);
  if (!r.ok) throw new UpstreamError('SignalBox couldn\'t read inside that file (is ffprobe installed, and is the file complete?)', 422);
  let j;
  try { j = JSON.parse(r.stdout); } catch { throw new UpstreamError('ffprobe gave an unreadable answer', 502); }
  const streams = j.streams || [];
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  let an = 0;
  let sn = 0;
  const audio = streams.filter((s) => s.codec_type === 'audio').map((s) => ({
    n: an++, codec: s.codec_name || '', profile: s.profile || '', channels: num(s.channels), language: (s.tags && s.tags.language) || '',
    title: String((s.tags && s.tags.title) || '').slice(0, 80), default: !!(s.disposition && s.disposition.default),
  }));
  const subs = streams.filter((s) => s.codec_type === 'subtitle').map((s) => ({
    n: sn++, codec: s.codec_name || '', language: (s.tags && s.tags.language) || '', title: String((s.tags && s.tags.title) || '').slice(0, 80),
    text: ['subrip', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'].includes(s.codec_name),
    forced: !!(s.disposition && s.disposition.forced), sdh: !!(s.disposition && s.disposition.hearing_impaired),
  }));
  const out = {
    duration: num(j.format && j.format.duration) || num(v && v.duration),
    container: extname(file.path).toLowerCase(),
    video: v ? {
      codec: v.codec_name || '', profile: v.profile || '', pixFmt: v.pix_fmt || '', width: num(v.width), height: num(v.height), dar: shape(v),
      bitDepth: /10|12/.test(v.pix_fmt || '') || /10/.test(v.profile || '') ? 10 : 8,
      hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer), dolbyVision: (v.side_data_list || []).some((d) => /dovi|dolby/i.test(d.side_data_type || '')),
    } : null,
    audio, subs,
  };
  probes.set(key, out);
  if (probes.size > 300) probes.delete(probes.keys().next().value);
  return out;
}

/* ---------- Direct, audio-only or full conversion ---------- */

const NICE = { h264: 'H.264', hevc: 'HEVC', vp9: 'VP9', av1: 'AV1', mpeg4: 'MPEG-4 (XviD/DivX)', msmpeg4v3: 'DivX 3', mpeg2video: 'MPEG-2', vc1: 'VC-1', wmv3: 'WMV', aac: 'AAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', dts: 'DTS', truehd: 'Dolby TrueHD', mp3: 'MP3', opus: 'Opus', flac: 'FLAC', vorbis: 'Vorbis', pcm_s16le: 'PCM', pcm_s24le: 'PCM' };
export const nice = (c) => NICE[c] || String(c || '').toUpperCase();

export function audioLabel(a) {
  const lang = a.language && a.language !== 'und' ? (new Intl.DisplayNames(['en'], { type: 'language' }).of(a.language.length === 3 ? ({ eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', por: 'pt', rus: 'ru' }[a.language] || a.language) : a.language) || a.language) : '';
  const ch = a.channels >= 8 ? '7.1' : a.channels >= 6 ? '5.1' : a.channels === 2 ? 'Stereo' : a.channels === 1 ? 'Mono' : '';
  return [a.title || lang || `Track ${a.n + 1}`, nice(a.codec), ch].filter(Boolean).join(' · ');
}

/**
 * caps: what the asking browser said it can play ({ hevc, ac3, eac3 } as booleans), and tracks: it can switch audio tracks
 *   itself, so another one than the file's own doesn't need converting.
 * want: { audio: n } to pick a different audio track, { height } to cap the picture.
 */
export function decide(p, caps = {}, wantIn = {}) {
  let want = { ...wantIn };
  const v = p.video;
  const why = [];
  if (!v) return { mode: 'none', why: ['There\'s no video in this file'] };
  const def = (p.audio.find((a) => a.default) || p.audio[0] || { n: 0 });
  const track = (want.audio == null || want.audio === '' ? null : p.audio.find((a) => a.n === Number(want.audio))) || def;
  const tv = caps.client === 'roku';
  // Browsers: H.264/VP9/AV1 (+HEVC if they say so). Roku: H.264 always, the rest if the TV says it can.
  const videoOk = (v.codec === 'h264' && v.bitDepth === 8)
    || (tv ? (v.codec === 'vp9' && !!caps.vp9) || (v.codec === 'av1' && !!caps.av1) : v.codec === 'vp9' || v.codec === 'av1')
    || (v.codec === 'hevc' && !!caps.hevc && (v.bitDepth === 8 || !!caps.hevc10));
  const noMkv = !tv && caps.mkv === false && p.container === '.mkv'; // Safari can't open MKV
  const containerOk = !noMkv && (tv ? ['.mp4', '.m4v', '.mkv', '.mov'] : ['.mp4', '.m4v', '.mkv', '.webm', '.mov']).includes(p.container);
  const audioOk = (a) => !a || (tv ? ['aac', 'mp3', 'flac'] : ['aac', 'mp3', 'opus', 'flac', 'vorbis']).includes(a.codec)
    || (a.codec === 'ac3' && !!caps.ac3) || (a.codec === 'eac3' && !!caps.eac3) || (tv && a.codec === 'dts' && !!caps.dts);
  if (tv && Number(caps.maxHeight) && v.height > Number(caps.maxHeight) + 8 && !want.height) want = { ...want, height: Number(caps.maxHeight) };
  const height = Math.min(Number(want.height) || Infinity, settings().maxHeight);

  if (!videoOk) why.push(v.codec === 'h264' ? '10-bit H.264 doesn\'t play in browsers' : v.codec === 'hevc' ? 'This browser can\'t play HEVC video' : `Browsers can't play ${nice(v.codec)} video`);
  if (!containerOk) why.push(noMkv ? 'This browser can\'t open MKV files' : `Browsers can't open ${p.container || 'this kind of'} files`);
  if (!audioOk(track)) why.push(`This browser can't play ${nice(track.codec)} audio`);
  const pickedOther = track.n !== def.n && !caps.tracks;
  if (pickedOther) why.push('A different audio track was picked');

  const tooBig = tv && Number(want.height) && v.height > Number(want.height) + 8;
  if (tooBig) why.push(`Lowering ${v.height}p to fit this TV`);
  if (videoOk && containerOk && audioOk(track) && !pickedOther && !tooBig) return { mode: 'direct', audio: track.n, why: [] };
  // TVs get converted video as HLS, which needs every part cut at a fixed length, so the picture is always re-made
  if (tv) return { mode: 'full', audio: track.n, why, height: Math.min(Number(want.height) || settings().maxHeight, settings().maxHeight, v.height || 1080) };
  // Keeping the video as it is costs almost nothing, so only convert it when it won't play (or a lower quality was asked for)
  if (videoOk && !(Number(want.height) && v.height > Number(want.height) + 8)) return { mode: 'audio', audio: track.n, why, height: v.height };
  return { mode: 'full', audio: track.n, why: why.length ? why : ['Lowering the quality to fit'], height: Math.min(height, v.height || height) };
}

/* ---------- Running ffmpeg ---------- */

const active = new Map(); // id → { userId, kill, title, mode, startedAt }
let nextSession = 1;
export const activeSessions = () => [...[...active.values()].map(({ kill, ...rest }) => rest), ...hlsActive()];

export function videoArgs(method, height, p, tl) {
  const h = Math.max(144, Math.round(Math.min(height, p.video.height || height) / 2) * 2);
  const mbps = MBPS[[...HEIGHTS].reverse().find((x) => x >= h) || 2160] || 8;
  const rate = ['-b:v', `${mbps}M`, '-maxrate', `${Math.round(mbps * 1.5)}M`, '-bufsize', `${mbps * 2}M`];
  const gop = ['-g', '48', '-keyint_min', '48'];
  const tonemap = p.video.hdr && tl.filters.zscale && tl.filters.tonemap
    ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,'
    : '';
  if (method === 'vaapi') {
    return { pre: ['-hwaccel', 'vaapi', '-hwaccel_device', DRI, '-hwaccel_output_format', 'vaapi'], args: ['-vf', `scale_vaapi=w=-2:h=${h}:format=nv12`, '-c:v', 'h264_vaapi', ...rate, ...gop] };
  }
  if (method === 'nvenc') return { pre: [], args: ['-vf', `${tonemap}scale=-2:${h},format=yuv420p`, '-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', ...rate, ...gop] };
  if (method === 'qsv') return { pre: [], args: ['-vf', `${tonemap}scale=-2:${h},format=nv12`, '-c:v', 'h264_qsv', '-preset', 'veryfast', ...rate, ...gop] };
  return { pre: [], args: ['-vf', `${tonemap}scale=-2:${h},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-profile:v', 'high', ...rate.slice(2), ...gop] };
}

function buildArgs({ file, p, mode, start, audio, height, method, tl }) {
  const pre = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  let v = { pre: [], args: ['-c:v', 'copy', ...(p.video.codec === 'hevc' ? ['-tag:v', 'hvc1'] : [])] };
  if (mode === 'full') v = videoArgs(method, height, p, tl);
  return [
    ...pre, ...v.pre, '-ss', String(Math.max(0, start)), '-i', file.path,
    '-map', '0:v:0', '-map', `0:a:${audio}?`, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
    ...v.args,
    '-c:a', 'aac', '-ac', '2', '-b:a', '192k',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-frag_duration', '1000000', 'pipe:1',
  ];
}

/** The picture an `audio` conversion can start on: the last whole one (keyframe) at or before `at` seconds. The video is
 *  copied as it is there, so ffmpeg starts at that picture whatever time it's asked for, and the player has to know where. */
export async function startPoint(file, at) {
  if (!(at > 0)) return 0;
  const r = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-select_streams', 'v:0', '-read_intervals', `${at.toFixed(3)}%+#1`, '-show_entries', 'packet=pts_time,flags:format=start_time', file.path], 15000);
  let k = NaN;
  try {
    const j = JSON.parse(r.stdout);
    const p = (j.packets || [])[0];
    if (p && /K/.test(p.flags)) k = Number(p.pts_time) - num(j.format && j.format.start_time);
  } catch { /* unreadable: say so below */ }
  return k >= 0 && k <= at + 0.5 ? Math.min(k, at) : null;
}

/** Streams a converted file. A failed hardware encoder falls back to software before anything is sent. */
export async function stream(req, res, user, file, p, { mode, start, audio, height, title }) {
  const s = settings();
  if (!s.enabled) throw new UpstreamError('Converting is turned off in Settings → Video playback', 409);
  const tl = await tools();
  if (!tl.ffmpeg) throw new UpstreamError('ffmpeg isn\'t installed in this container', 501);
  // One conversion per person (a new one replaces their old one), and a limit for the whole server
  for (const [id, x] of active) if (x.userId === user.id) { x.kill(); active.delete(id); }
  if (active.size >= s.maxSessions) throw new UpstreamError(`The server is already converting ${active.size} video${active.size === 1 ? '' : 's'} (the limit is ${s.maxSessions}). Try again in a bit, or ask the admin to raise it.`, 503);

  const id = nextSession++;
  let proc = null;
  let sent = false;
  let closed = false;
  const kill = () => { closed = true; if (proc && proc.exitCode === null) proc.kill('SIGKILL'); };
  active.set(id, { userId: user.id, kill, title: String(title || '').slice(0, 120), mode, method: mode === 'full' ? s.method : 'copy', startedAt: Date.now() });
  req.on('close', () => { kill(); active.delete(id); });

  const attempt = (method) => new Promise((resolve) => {
    const args = buildArgs({ file, p, mode, start, audio, height, method, tl });
    proc = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    proc.stdout.on('data', (chunk) => {
      if (closed) return;
      if (!sent) {
        sent = true;
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-SignalBox-Mode': mode });
      }
      if (!res.write(chunk)) { proc.stdout.pause(); res.once('drain', () => proc && proc.stdout.resume()); }
    });
    proc.on('error', (e) => resolve({ ok: false, err: e.message }));
    proc.on('close', (code) => resolve({ ok: code === 0 || closed, err: err.trim() }));
  });

  let r = await attempt(mode === 'full' ? s.method : 'software');
  if (!r.ok && !sent && !closed && mode === 'full' && s.method !== 'software') {
    console.error(`[signalbox] ${s.method} encoding failed, falling back to software: ${r.err.split('\n').slice(-2).join(' ')}`);
    r = await attempt('software');
  }
  active.delete(id);
  if (closed) return;
  if (!sent) throw new UpstreamError(`Converting didn't work: ${(r.err || 'ffmpeg stopped').split('\n').filter(Boolean).slice(-1)[0].slice(0, 200)}`, 500);
  res.end();
}

/* ---------- Preview pictures for the seek bar ---------- */

const thumbs = new Map(); // "path|seconds" → JPEG, oldest first
let thumbsRunning = 0;
let thumbBytes = 0;
const THUMB_BYTES = 16 * 1024 * 1024; // kept in memory, oldest dropped first

const thumbQueue = []; // pictures for a row of extras, waiting for a free spot

/** One small picture from the file at `t` seconds (the page asks in 10-second steps). Kept in memory once made.
 *  Two are made at a time. The seek bar gives up when that's full (it has moved on by then); with `wait`, it takes its turn. */
export async function thumbnail(file, t, { wait = false } = {}) {
  const key = `${file.path}|${t}`;
  if (thumbs.has(key)) { const b = thumbs.get(key); thumbs.delete(key); thumbs.set(key, b); return b; }
  const tl = await tools();
  if (!tl.ffmpeg) throw new UpstreamError('ffmpeg isn\'t installed in this container', 501);
  if (thumbsRunning >= 2) {
    if (!wait || thumbQueue.length >= 60) throw new UpstreamError('Busy making other previews', 503);
    await new Promise((r) => thumbQueue.push(r)); // whoever finishes hands over their spot
    if (thumbs.has(key)) { nextThumb(); return thumbs.get(key); }
  } else thumbsRunning++;
  try {
    const img = await new Promise((resolve, reject) => {
      const proc = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', String(t), '-i', file.path,
        '-map', '0:v:0', '-frames:v', '1', '-an', '-sn', '-vf', 'scale=-2:144:flags=fast_bilinear,format=yuvj420p', '-q:v', '7', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks = [];
      let err = '';
      const timer = setTimeout(() => proc.kill('SIGKILL'), 8000);
      proc.stdout.on('data', (c) => chunks.push(c));
      proc.stderr.on('data', (d) => { if (err.length < 2000) err += d; });
      proc.on('error', (e) => { clearTimeout(timer); reject(e); });
      proc.on('close', (code) => {
        clearTimeout(timer);
        const b = Buffer.concat(chunks);
        if (code === 0 && b.length) resolve(b); else reject(new UpstreamError('No picture at that point', 404, err.trim().slice(-200)));
      });
    });
    thumbs.set(key, img);
    thumbBytes += img.length;
    while (thumbs.size > 800 || thumbBytes > THUMB_BYTES) { const k = thumbs.keys().next().value; thumbBytes -= thumbs.get(k).length; thumbs.delete(k); }
    return img;
  } finally {
    nextThumb();
  }
}
function nextThumb() { const next = thumbQueue.shift(); if (next) next(); else thumbsRunning--; }

/** A 2-second test encode with the chosen method, so the admin knows it really works. */
export async function testMethod(method) {
  if (!METHODS.includes(method)) throw new UpstreamError('Unknown method', 400);
  const tl = await tools();
  if (!tl.ffmpeg) return { ok: false, message: 'ffmpeg isn\'t installed in this container' };
  if (!tl.encoders[method]) return { ok: false, message: `This ffmpeg wasn't built with ${method === 'software' ? 'libx264' : `h264_${method}`}` };
  if (method === 'vaapi' && !tl.dri) return { ok: false, message: `No GPU device at ${DRI}. Pass it into the container (devices: - /dev/dri:/dev/dri).` };
  const fake = { video: { height: 720, hdr: false }, audio: [] };
  const v = method === 'vaapi'
    ? { pre: ['-init_hw_device', `vaapi=va:${DRI}`, '-filter_hw_device', 'va'], args: ['-vf', 'format=nv12,hwupload', '-c:v', 'h264_vaapi', '-b:v', '4M'] }
    : videoArgs(method, 720, fake, tl);
  const t0 = Date.now();
  const r = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...v.pre, '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-t', '4', ...v.args, '-f', 'null', '-'], 60000);
  const secs = (Date.now() - t0) / 1000;
  if (!r.ok) return { ok: false, message: (r.stderr.trim().split('\n').filter(Boolean).slice(-1)[0] || 'It failed').slice(0, 240) };
  const speed = 4 / Math.max(0.05, secs);
  return { ok: true, message: `Converted 4 seconds of 720p in ${secs.toFixed(1)} s (about ${speed.toFixed(1)}× real time)`, speed };
}

export function killAll() {
  for (const x of active.values()) x.kill();
  active.clear();
  stopAllHls();
}


/* ---------- HLS for TVs: 6-second parts, made on demand ---------- */
//
// The playlist lists every part of the whole file up front, so the TV can seek anywhere.
// Parts are made by one ffmpeg per viewer; asking for a part far from where ffmpeg is restarts it there.
// Each part starts on a forced keyframe at an exact multiple of 6 s, with real timestamps, so restarts line up.

import { mkdtempSync, rmSync, statSync, readdirSync, createReadStream as hlsRead } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const SEG = 6;
const clockOf = (sec) => { const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const x = Math.floor(sec % 60); return `${h ? `${h}:` : ''}${h ? String(m).padStart(2, '0') : m}:${String(x).padStart(2, '0')}`; };
const hlsSessions = new Map(); // key → { dir, proc, start, last, userId, title, ended }
export const HLS_ROOT = process.env.SB_HLS_DIR || tmpdir();
// ffmpeg converts several times faster than people watch. Left alone it would fill the temp folder with the
// rest of the film, so it's paused once it's this many parts ahead of what was asked for, and woken up again
// when the viewer gets within half of that.
const AHEAD = Math.max(4, Number(process.env.SB_HLS_AHEAD) || 30); // parts (6 s each): 3 minutes
const CAN_PAUSE = process.platform !== 'win32';
function pauseHls(s, on) {
  if (!CAN_PAUSE || !s.proc || s.proc.exitCode !== null || s.paused === on) return;
  try { s.proc.kill(on ? 'SIGSTOP' : 'SIGCONT'); s.paused = on; } catch { /* already gone */ }
}
/** Folders of conversions running now (the clean-up leaves these alone) */
export const hlsDirs = () => [...hlsSessions.values()].map((s) => s.dir);

export function hlsPlaylist(duration, query) {
  const n = Math.max(1, Math.ceil(duration / SEG));
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${SEG}`, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD'];
  for (let i = 0; i < n; i++) {
    const d = i === n - 1 ? Math.max(0.1, duration - SEG * (n - 1)) : SEG;
    lines.push(`#EXTINF:${d.toFixed(3)},`, `${i}.ts?${query}`);
  }
  lines.push('#EXT-X-ENDLIST', '');
  return lines.join('\n');
}

/** "Auto" quality for Apple devices: a list of qualities they pick from as the connection allows.
 *  The one they start with comes first: 720p starts quickly away from home and steps up when it can. */
export function hlsMaster(p, query) {
  const src = (p.video && p.video.height) || 1080;
  const cap = Math.min(settings().maxHeight, 1080, src + 8);
  let heights = [1080, 720, 480].filter((x) => x <= cap);
  if (!heights.length) heights = [src];
  const order = [...heights.filter((x) => x === 720), ...heights.filter((x) => x !== 720)];
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-INDEPENDENT-SEGMENTS'];
  for (const h of order) {
    const mbps = MBPS[[...HEIGHTS].reverse().find((x) => x >= h) || 2160] || 8;
    const w = Math.round(((p.video && p.video.width && p.video.height) ? (p.video.width * h) / p.video.height : (h * 16) / 9) / 2) * 2;
    const q = new URLSearchParams(query);
    q.set('height', String(h));
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${Math.round((mbps * 1.5 + 0.2) * 1e6)},AVERAGE-BANDWIDTH=${Math.round((mbps + 0.2) * 1e6)},RESOLUTION=${w}x${h},CODECS="avc1.640028,mp4a.40.2"`, `index.m3u8?${q}`);
  }
  lines.push('');
  return lines.join('\n');
}

function stopHls(key) {
  const s = hlsSessions.get(key);
  if (!s) return;
  if (s.proc && s.proc.exitCode === null) s.proc.kill('SIGKILL');
  try { rmSync(s.dir, { recursive: true, force: true }); } catch { /* already gone */ }
  hlsSessions.delete(key);
}

// Tidy up sessions nobody has asked for in a while
setInterval(() => { for (const [k, s] of hlsSessions) if (Date.now() - s.last > 90000) stopHls(k); }, 30000).unref();

function furthestOf(s) { const have = produced(s); return have.length ? Math.max(...have) : s.start - 1; }

function produced(s) {
  try {
    return readdirSync(s.dir).filter((f) => /^\d+\.ts$/.test(f)).map((f) => Number(f.slice(0, -3)));
  } catch { return []; }
}

async function startHls(key, { user, file, p, n, audio, height, title }) {
  stopHls(key);
  const s = settings();
  // Same limits as the web player: one per person, and the server-wide cap
  for (const [k, x] of hlsSessions) if (x.userId === user.id && k !== key) stopHls(k);
  for (const [id, x] of active) if (x.userId === user.id) { x.kill(); active.delete(id); }
  if (hlsSessions.size + active.size >= s.maxSessions) throw new UpstreamError(`The server is already converting ${s.maxSessions} video${s.maxSessions === 1 ? '' : 's'}. Try again in a bit.`, 503);
  const tl = await tools();
  stopHls(key); // another request may have started one in the meantime
  const dir = mkdtempSync(join(HLS_ROOT, 'sb-hls-'));
  const start = n * SEG;
  const run1 = (method) => {
    const v = videoArgs(method, height, p, tl);
    const args = [
      '-hide_banner', '-loglevel', 'error', '-nostdin', ...v.pre, '-ss', String(start), '-i', file.path,
      '-map', '0:v:0', '-map', `0:a:${audio}?`, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
      ...v.args.filter((x, i, a) => !(x === '-g' || a[i - 1] === '-g' || x === '-keyint_min' || a[i - 1] === '-keyint_min')),
      '-force_key_frames', `expr:gte(t,n_forced*${SEG})`, '-sc_threshold', '0',
      '-c:a', 'aac', '-ac', '2', '-b:a', '192k',
      '-output_ts_offset', String(start),
      '-f', 'hls', '-hls_time', String(SEG), '-hls_list_size', '0', '-hls_segment_type', 'mpegts',
      '-start_number', String(n), '-hls_flags', 'temp_file+independent_segments',
      '-hls_segment_filename', join(dir, '%d.ts'), join(dir, 'index.m3u8'),
    ];
    const proc = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    proc.on('error', (e) => { err += `${e.message}\n`; }); // ffmpeg missing: the 'close' below reports it instead of crashing
    proc.stderr.on('data', (d) => { if (err.length < 3000) err += d; });
    return { proc, errText: () => err };
  };
  let method = s.method;
  let r = run1(method);
  const sess = { dir, proc: r.proc, start: n, last: Date.now(), userId: user.id, title, ended: false, error: '', wanted: [] };
  hlsSessions.set(key, sess);
  const watch = (rr) => rr.proc.on('close', (code) => {
    if (hlsSessions.get(key) !== sess || sess.proc !== rr.proc) return;
    if (code !== 0 && method !== 'software' && !produced(sess).length) {
      console.error(`[signalbox] ${method} HLS encoding failed, falling back to software: ${rr.errText().trim().split('\n').slice(-1)[0] || ''}`);
      method = 'software';
      const again = run1('software');
      sess.proc = again.proc;
      watch(again);
      return;
    }
    sess.ended = true;
    if (code !== 0) sess.error = rr.errText().trim().split('\n').filter(Boolean).slice(-1)[0] || `ffmpeg stopped (${code})`;
  });
  watch(r);
  return sess;
}

/** Sends part n, starting or moving ffmpeg when needed. */
export async function hlsSegment(req, res, { key, user, file, p, n, audio, height, title }, deadline = Date.now() + 45000) {
  const total = Math.max(1, Math.ceil((p.duration || 0) / SEG));
  if (!Number.isInteger(n) || n < 0 || n >= total) throw new UpstreamError('No such part', 404);
  if (!settings().enabled) throw new UpstreamError('Converting is turned off in Settings → Video playback', 409);
  let s = hlsSessions.get(key);
  const have = s ? produced(s) : [];
  const furthest = have.length ? Math.max(...have) : (s ? s.start - 1 : -1);
  // Restart when the part is behind where ffmpeg started, or well ahead of where it has got to
  const t0 = Date.now();
  if (!s || n < s.start || n > furthest + 4 || (s.ended && !have.includes(n))) {
    const why = !s ? 'new' : n < s.start ? `asked for part ${n}, behind part ${s.start}` : s.ended ? 'restarting' : `asked for part ${n}, ahead of part ${furthest}`;
    s = await startHls(key, { user, file, p, n, audio, height, title });
    console.log(`[signalbox] HLS: converting "${title || 'a video'}" for ${user.displayName || user.username || user.id} from ${clockOf(n * SEG)} at ${height}p with ${settings().method} (${why})`);
  }
  s.last = Date.now();
  if (s.paused && furthestOf(s) - n < AHEAD / 2) pauseHls(s, false);
  const path = join(s.dir, `${n}.ts`);
  s.wanted.push(n);
  try {
    while (true) {
      try { if (statSync(path).size > 0) break; } catch { /* not yet */ }
      if (s.ended && s.error) throw new UpstreamError(`Converting didn't work: ${s.error.slice(0, 200)}`, 500);
      if (s.ended) throw new UpstreamError('That part wasn\'t made', 500);
      if (Date.now() > deadline) throw new UpstreamError('Converting is taking too long on this server', 504);
      if (req.destroyed) return;
      // Another request moved ffmpeg elsewhere (a player starting over asks for a few places at once), so nobody makes
      // this part any more. The newest one goes first: ask again once that has what it wants.
      const now = hlsSessions.get(key);
      if (!now && [...hlsSessions.values()].some((x) => x.userId === user.id)) throw new UpstreamError('The player went on to another video or quality', 503);
      if (now !== s && (!now || !now.wanted.length || (n >= now.start && n <= furthestOf(now) + 4))) {
        await hlsSegment(req, res, { key, user, file, p, n, audio, height, title }, deadline);
        return;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally { s.wanted.splice(s.wanted.indexOf(n), 1); }
  const waited = Date.now() - t0;
  if (waited > 4000) console.log(`[signalbox] HLS: part ${n} of "${title || 'a video'}" took ${(waited / 1000).toFixed(1)} s to convert`);
  // Older parts aren't needed again unless the viewer seeks back (then ffmpeg restarts), so keep the folder small.
  // Not the ones another request is waiting for.
  for (const k of produced(s)) if (k < n - 3 && !s.wanted.includes(k)) { try { rmSync(join(s.dir, `${k}.ts`)); } catch { /* fine */ } }
  if (furthestOf(s) - n >= AHEAD) pauseHls(s, true);
  const size = statSync(path).size;
  res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Content-Length': String(size), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  pump(hlsRead(path), res);
}

export function hlsActive() {
  return [...hlsSessions.values()].map((s) => ({ title: s.title, mode: 'full', method: settings().method, startedAt: s.last, userId: s.userId }));
}
export function stopAllHls() { for (const k of [...hlsSessions.keys()]) stopHls(k); }
