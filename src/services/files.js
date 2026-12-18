// Files and photos: PhotoPrism (library counts), FileBrowser (storage used) and Seafile (libraries and storage).

import { links, need, svc } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, base, bearer, tested, ago, bytes, str } from './kit.js';

const { remember, clear } = cacheSet();
export const clearCaches = () => { clear(); fbToken = null; };

/* ---------- PhotoPrism: an app password (Settings → Account → Apps and Devices) sent as a bearer token ---------- */

function pp(path, conn) {
  const s = conn || need('photoprism');
  return request(`${base(s)}/api/v1${path}`, { service: 'PhotoPrism', timeout: 8000, headers: bearer(s.key) });
}

export function testPhotoprism(conn) {
  return tested(async () => {
    const c = await pp('/config', conn);
    if (!c || !c.count) throw new UpstreamError('PhotoPrism answered, but not with its library. Use an app password with at least read access.', 400);
    return { version: str(c.version, 40).split('-')[0] };
  }, { name: 'PhotoPrism', refused: 'PhotoPrism refused that app password' });
}

export const photoprismCard = remember(5 * 60000, async () => {
  const [c, recent] = await Promise.all([pp('/config'), pp('/photos?count=6&order=newest&merged=true').catch(() => [])]);
  const n = c.count || {};
  return {
    sum: `${num(n.all || n.photos).toLocaleString('en-US')} items`,
    stats: [
      { label: 'Photos', value: num(n.photos).toLocaleString('en-US') }, { label: 'Videos', value: num(n.videos).toLocaleString('en-US') },
      { label: 'Albums', value: num(n.albums).toLocaleString('en-US') }, { label: 'To review', value: num(n.review).toLocaleString('en-US'), tone: num(n.review) ? 'warn' : undefined },
    ],
    sections: [{ title: 'Newest', rows: (Array.isArray(recent) ? recent : []).map((p) => ({ title: str(p.Title || p.FileName || 'Photo'), sub: str([p.PlaceLabel, p.CameraModel].filter(Boolean).join(' · '), 80), right: ago(Date.parse(p.TakenAt || p.CreatedAt)) })), empty: 'No photos yet.' }],
    links: links('photoprism'),
  };
});

/* ---------- FileBrowser: sign in for a token (X-Auth header) ---------- */

let fbToken = null;
async function fbLogin(s) {
  let res;
  try {
    res = await fetch(`${base(s)}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: s.username || '', password: s.password || '', recaptcha: '' }), signal: AbortSignal.timeout(8000), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`FileBrowser ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  const text = (await res.text()).trim();
  if (res.status === 403 || res.status === 401) throw new UpstreamError('FileBrowser didn\'t accept that username and password', 400);
  if (!res.ok || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(text.replace(/^"|"$/g, ''))) throw new UpstreamError('That doesn\'t look like FileBrowser', 400);
  return text.replace(/^"|"$/g, '');
}
async function fb(path, conn) {
  const s = conn || need('filebrowser');
  let token;
  if (conn && conn !== svc('filebrowser')) token = await fbLogin(s);
  else {
    if (!fbToken || Date.now() - fbToken.at > 60 * 60000) fbToken = { at: Date.now(), token: fbLogin(s).catch((e) => { fbToken = null; throw e; }) };
    token = await fbToken.token;
  }
  try {
    return await request(`${base(s)}/api${path}`, { service: 'FileBrowser', timeout: 8000, headers: { 'X-Auth': token } });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) { fbToken = null; }
    throw err;
  }
}

export function testFilebrowser(conn) {
  return tested(async () => {
    const u = await fb('/usage/', conn);
    if (!u || u.total == null) throw new UpstreamError('That doesn\'t look like FileBrowser', 400);
    return { version: '' };
  }, { name: 'FileBrowser', refused: 'FileBrowser didn\'t accept that username and password' });
}

export const filebrowserCard = remember(5 * 60000, async () => {
  const [u, shares] = await Promise.all([fb('/usage/'), fb('/shares').catch(() => [])]);
  const pct = num(u.total) ? Math.round((num(u.used) / num(u.total)) * 100) : 0;
  return {
    sum: `${pct}% used`,
    stats: [{ label: 'Used', value: bytes(u.used) }, { label: 'Free', value: bytes(Math.max(0, num(u.total) - num(u.used))), tone: pct >= 90 ? 'bad' : pct >= 80 ? 'warn' : 'ok' }, { label: 'Share links', value: String((Array.isArray(shares) ? shares : []).length) }],
    sections: [],
    links: links('filebrowser'),
  };
});

/* ---------- Seafile: an API token (Authorization: Token …) ---------- */

function sf(path, conn) {
  const s = conn || need('seafile');
  return request(`${base(s)}/api2${path}`, { service: 'Seafile', timeout: 8000, headers: { Authorization: `Token ${s.key || ''}` } });
}

export function testSeafile(conn) {
  return tested(async () => {
    const a = await sf('/account/info/', conn);
    if (!a || a.usage == null) throw new UpstreamError('That doesn\'t look like Seafile', 400);
    const info = await sf('/server-info/', conn).catch(() => null);
    return { version: str(info && info.version, 20) };
  }, { name: 'Seafile', refused: 'Seafile refused that token' });
}

export const seafileCard = remember(5 * 60000, async () => {
  const [a, repos] = await Promise.all([sf('/account/info/'), sf('/repos/').catch(() => [])]);
  const list = (Array.isArray(repos) ? repos : []).sort((x, y) => num(y.mtime) - num(x.mtime));
  const quota = num(a.total) > 0 ? num(a.total) : 0;
  return {
    sum: `${list.length} libraries`,
    stats: [{ label: 'Used', value: bytes(a.usage) }, { label: quota ? 'Quota' : 'Quota', value: quota ? bytes(quota) : 'No limit' }, { label: 'Libraries', value: String(list.length) }],
    sections: [{ title: 'Recently changed', rows: list.slice(0, 6).map((r) => ({ title: str(r.name || 'Library'), sub: r.encrypted ? 'Encrypted' : '', right: `${bytes(r.size)} · ${ago(num(r.mtime) * 1000)}` })), empty: 'No libraries yet.' }],
    links: links('seafile'),
  };
});
