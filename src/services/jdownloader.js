// JDownloader 2 through MyJDownloader (api.jdownloader.org): the downloads list, speed, pause and resume.
// Every request is signed (HMAC-SHA256) and the bodies are AES-128-CBC encrypted with keys made from
// the account's email and password, the same way JDownloader's own web app does it. The password
// never leaves SignalBox: only the email and the signed request go to MyJDownloader.

import { createHash, createHmac, createCipheriv, createDecipheriv } from 'node:crypto';
import { need, svc } from './catalog.js';
import { num, UpstreamError } from '../util.js';
import { base, str } from './kit.js';

const APP_KEY = 'SignalBox';
const sha = (...parts) => createHash('sha256').update(Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(String(p), 'utf8'))))).digest();
const secret = (email, password, domain) => sha(String(email || '').toLowerCase() + String(password || '') + domain);
const sign = (key, data) => createHmac('sha256', key).update(data).digest('hex');

export function encrypt(token, text) {
  const c = createCipheriv('aes-128-cbc', token.subarray(16, 32), token.subarray(0, 16));
  return Buffer.concat([c.update(text, 'utf8'), c.final()]).toString('base64');
}
export function decrypt(token, b64) {
  const d = createDecipheriv('aes-128-cbc', token.subarray(16, 32), token.subarray(0, 16));
  return Buffer.concat([d.update(Buffer.from(String(b64).trim(), 'base64')), d.final()]).toString('utf8');
}

let lastRid = 0;
const nextRid = () => { lastRid = Math.max(Date.now(), lastRid + 1); return lastRid; };

async function fetchText(url, opts, timeout = 10000) {
  let res;
  try {
    res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`MyJDownloader ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  return { status: res.status, text: await res.text() };
}

/** The error type MyJDownloader sends back, readable whether it came plain or encrypted. */
function errorType(text, ...tokens) {
  const tryParse = (t) => { try { return JSON.parse(t); } catch { return null; } };
  let e = tryParse(text);
  for (const t of tokens) { if (e) break; try { e = tryParse(decrypt(t, text)); } catch { /* not that key */ } }
  return (e && e.type) || '';
}

async function myGet(s, path, params, key) {
  const rid = nextRid();
  const q = `${path}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}${params.length ? '&' : ''}rid=${rid}`;
  const r = await fetchText(`${base(s)}${q}&signature=${sign(key, q)}`, { headers: { Accept: 'application/json' } });
  if (r.status !== 200) {
    const type = errorType(r.text, key);
    if (type === 'AUTH_FAILED' || type === 'EMAIL_INVALID' || type === 'EMAIL_FORBIDDEN') throw new UpstreamError('MyJDownloader didn\'t accept that email and password', 400);
    if (type === 'TOKEN_INVALID' || type === 'AUTH_FAILED_SESSION') throw Object.assign(new UpstreamError('MyJDownloader session ran out', 502), { stale: true });
    throw new UpstreamError(`MyJDownloader answered ${r.status}${type ? ` (${type})` : ''}`, 502);
  }
  return JSON.parse(decrypt(key, r.text));
}

async function connect(s) {
  if (!s.username || !s.password) throw new UpstreamError('Enter your MyJDownloader email and password', 400);
  const login = secret(s.username, s.password, 'server');
  const device = secret(s.username, s.password, 'device');
  const c = await myGet(s, '/my/connect', [['email', String(s.username).toLowerCase()], ['appkey', APP_KEY]], login);
  if (!c || !/^[0-9a-f]+$/i.test(c.sessiontoken || '')) throw new UpstreamError('That doesn\'t look like MyJDownloader', 400);
  const st = Buffer.from(c.sessiontoken, 'hex');
  const sess = { token: c.sessiontoken, server: sha(login, st), device: sha(device, st), at: Date.now() };
  const list = await myGet(s, '/my/listdevices', [['sessiontoken', sess.token]], sess.server);
  const devices = (list && list.list) || [];
  const want = String(s.device || '').trim().toLowerCase();
  const dev = (want && devices.find((d) => String(d.name || '').toLowerCase() === want)) || devices.find((d) => d.type === 'jd') || devices[0];
  if (!dev) throw new UpstreamError('JDownloader isn\'t online in that MyJDownloader account. Start JDownloader and sign it in to My.JDownloader.', 400);
  return { ...sess, deviceId: String(dev.id), deviceName: str(dev.name, 60), devices: devices.map((d) => str(d.name, 60)) };
}

let session = null; // a promise of the session, shared by requests made together
function getSession(s, fresh) {
  if (fresh || !session) session = connect(s).catch((err) => { session = null; throw err; });
  return session;
}
export const clearCaches = () => { session = null; };

async function action(path, params = [], { conn } = {}) {
  const s = conn || need('jdownloader');
  const run = async (sess) => {
    const rid = nextRid();
    const body = JSON.stringify({ url: path, params: params.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))), rid, apiVer: 1 });
    const r = await fetchText(`${base(s)}/t_${sess.token}_${sess.deviceId}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/aesjson-jd; charset=utf-8', Accept: 'application/json' }, body: encrypt(sess.device, body),
    });
    if (r.status !== 200) {
      const type = errorType(r.text, sess.device, sess.server);
      if (type === 'TOKEN_INVALID' || type === 'AUTH_FAILED') throw Object.assign(new UpstreamError('MyJDownloader session ran out', 502), { stale: true });
      if (/OFFLINE|NOT_REACHABLE|DEVICE/i.test(type)) throw new UpstreamError('JDownloader isn\'t online right now', 502);
      throw new UpstreamError(`JDownloader answered ${r.status}${type ? ` (${type})` : ''}`, 502);
    }
    const out = JSON.parse(decrypt(sess.device, r.text));
    return out ? out.data : null;
  };
  if (conn) return run(await connect(s));
  try {
    return await run(await getSession(s));
  } catch (err) {
    if (!err.stale) throw err;
    return run(await getSession(s, true)); // sign in again once
  }
}

export async function test(conn) {
  // The dashboard's health check of the saved account reuses its session instead of signing in every time
  if (conn && conn === svc('jdownloader')) { await action('/downloadcontroller/getCurrentState'); return { version: '' }; }
  const sess = await connect(conn);
  const sp = await action('/downloadcontroller/getSpeedInBps', [], { conn: { ...conn, device: sess.deviceName } }).catch(() => null);
  return { version: '', note: `Found ${sess.deviceName}${sess.devices.length > 1 ? ` (of ${sess.devices.length})` : ''}`, speed: num(sp) };
}

export const refresh = () => { lastQueue = null; };

const LINK_QUERY = { bytesLoaded: true, bytesTotal: true, speed: true, status: true, running: true, finished: true, enabled: true, eta: true, finishedDate: true, packageUUIDs: null };
let lastQueue = null;

/** Same shape as the other download clients in clients.js. */
export async function queue() {
  if (lastQueue && Date.now() - lastQueue.at < 1500) return lastQueue.value;
  const [links, state, speed] = await Promise.all([action('/downloadsV2/queryLinks', [LINK_QUERY]), action('/downloadcontroller/getCurrentState').catch(() => ''), action('/downloadcontroller/getSpeedInBps').catch(() => 0)]);
  const all = Array.isArray(links) ? links : [];
  const paused = /PAUSE|STOPPED|IDLE/i.test(String(state)) && all.some((l) => !l.finished);
  const items = all.filter((l) => !l.finished && l.enabled !== false).map((l) => {
    const size = num(l.bytesTotal);
    const done = num(l.bytesLoaded);
    const rate = num(l.speed);
    return {
      client: 'jdownloader', id: str(l.uuid, 40), name: str(l.name), percent: size ? Math.floor((done / size) * 1000) / 10 : 0, sizeBytes: size, leftBytes: Math.max(0, size - done), speedBps: rate,
      secondsLeft: num(l.eta) > 0 ? num(l.eta) : rate > 0 ? Math.round((size - done) / rate) : null,
      state: /error|failed|offline/i.test(String(l.status || '')) ? 'error' : paused ? 'paused' : l.running ? 'downloading' : 'queued',
    };
  });
  const value = { client: 'jdownloader', name: 'JDownloader', paused, speedBps: num(speed), freeBytes: null, items, post: [], finished: all.filter((l) => l.finished) };
  lastQueue = { at: Date.now(), value };
  return value;
}

export async function pause(paused) {
  const state = String(await action('/downloadcontroller/getCurrentState').catch(() => ''));
  if (!paused && /STOPPED|IDLE/i.test(state)) await action('/downloadcontroller/start');
  else await action('/downloadcontroller/pause', [!!paused]);
  lastQueue = null;
}

export async function act(what, id, files) {
  if (what !== 'remove') throw new UpstreamError('JDownloader can\'t do that from here', 400);
  await action('/downloadsV2/cleanup', [[Number(id)], [], 'DELETE_ALL', files ? 'REMOVE_LINKS_AND_DELETE_FILES' : 'REMOVE_LINKS_ONLY', 'SELECTED']);
  lastQueue = null;
}

export async function history(n) {
  const q = await queue();
  return q.finished.sort((a, b) => num(b.finishedDate) - num(a.finishedDate)).slice(0, n).map((l) => ({
    client: 'jdownloader', id: str(l.uuid, 40), name: str(l.name), ok: !/error|failed/i.test(String(l.status || '')), status: str(l.status || 'Finished', 40), message: '', sizeBytes: num(l.bytesTotal),
    finishedAt: num(l.finishedDate) || null, seconds: null, category: '',
  }));
}
