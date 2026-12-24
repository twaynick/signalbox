// SignalBox's service worker: lets the page open, and downloaded videos play, with no connection.
//
// - The page itself (index.html, app.js, term.js, together.js, app.css, fonts, logo) is fetched fresh every time,
//   and the last good copy is kept for when the network is gone.
// - Downloads live in the "sb-offline" cache under /offline/… and are answered from there,
//   including the byte ranges a video player asks for.
// - Notifications: shows what the server sent (src/push.js) and opens its page when it's tapped.
// - Everything else (the API, video streams) goes straight to the server, untouched.

const SHELL = 'sb-shell';
const OFFLINE = 'sb-offline';
const SHELL_FILES = ['/', '/app.js', '/term.js', '/together.js', '/app.css', '/logo.svg', '/splash.js', '/splash.svg', '/loading.svg', '/fonts/exo-2-latin-400-normal.woff2', '/fonts/exo-2-latin-600-normal.woff2', '/fonts/exo-2-latin-800-normal.woff2', '/fonts/share-tech-mono-latin-400-normal.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/offline/')) { e.respondWith(fromOffline(req)); return; }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/tv') || url.pathname === '/sw.js' || url.pathname === '/healthz') return;
  e.respondWith(freshOrKept(req, url));
});

// Safari 18.4 and later shows these without asking us; this is for every other browser. Whatever arrives, something
// has to be shown, or browsers take the permission away.
self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json().notification || {}; } catch { /* show the plain one */ }
  e.waitUntil(self.registration.showNotification(n.title || 'SignalBox', {
    body: n.body || '', icon: '/icon-192.png', badge: '/badge-96.png', data: { url: n.navigate || '/' }, ...(n.tag ? { tag: n.tag, renotify: true } : {}),
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  let url = new URL('/', self.location.origin);
  try { const u = new URL(e.notification.data.url); if (u.origin === url.origin) url = u; } catch { /* just open SignalBox */ }
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).filter((c) => !new URL(c.url).pathname.startsWith('/tv'));
    const c = open.find((x) => x.focused) || open[0];
    if (c) {
      try { await c.navigate(url.href); } catch { return self.clients.openWindow(url.href); } // that window can't be moved
      return c.focus().catch(() => {});
    }
    return self.clients.openWindow(url.href);
  })());
});

/** The network first; the kept copy when there's no network. Pages all share index.html. */
async function freshOrKept(req, url) {
  const asPage = req.mode === 'navigate';
  const keyUrl = asPage ? '/' : url.pathname;
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') { // the page's own files (all small): keep the latest copy
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(keyUrl, copy)).catch(() => {});
    }
    return res;
  } catch (err) {
    const kept = await caches.match(keyUrl, { cacheName: SHELL, ignoreVary: true, ignoreSearch: true });
    if (kept) return kept;
    throw err;
  }
}

/** A downloaded file, whole or the part a player asks for. */
async function fromOffline(req) {
  const cache = await caches.open(OFFLINE);
  const hit = await cache.match(new URL(req.url).pathname, { ignoreVary: true, ignoreSearch: true });
  if (!hit) return new Response('Not downloaded on this device', { status: 404 });
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!range || (!range[1] && !range[2])) {
    const h = new Headers(hit.headers);
    h.set('Accept-Ranges', 'bytes');
    return new Response(hit.body, { status: 200, headers: h });
  }
  const blob = await hit.blob();
  const size = blob.size;
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': hit.headers.get('Content-Type') || 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' },
  });
}
