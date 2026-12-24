// Runs the Roku app in a browser with the brs-engine simulator, against a SignalBox server.
// Serves the simulator files and the app, and passes /api and /healthz through to SignalBox,
// all from one address (the simulator needs cross-origin isolation, so everything is same-origin).
//   node tests/roku/harness.mjs <signalbox-url> <node_modules-dir> <app-zip> [port]
// In the page: start(registry, deepLink?) launches the app; brs.sendInput({...}) sends a deep link while it runs.
// (node_modules-dir holds brs-engine and brs-scenegraph: npm i --no-save brs-engine brs-scenegraph)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const [target, modules, appZip, portArg] = process.argv.slice(2);
const assetsZip = join(modules, 'brs-scenegraph/assets/common.zip');
const libFile = (f) => join(modules, f === 'brs-sg.js' ? 'brs-scenegraph/lib' : 'brs-engine/lib', f);
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.zip': 'application/zip' };
const ISO = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' };
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#000}canvas{width:1920px;height:1080px;display:block}</style></head>
<body><canvas id="display" width="1920" height="1080"></canvas><video id="player" style="display:none"></video>
<script src="brs.api.js"></script>
<script>
window.log = [];
window.start = async (registry, deepLink) => {
  brs.subscribe('harness', (event, data) => { window.log.push(event + ': ' + (typeof data === 'string' ? data : JSON.stringify(data)).slice(0, 300)); });
  await brs.initialize({
    developerId: 'sbdev', friendlyName: 'Living Room TV', deviceModel: '7000X', displayMode: '1080p',
    registry: new Map(Object.entries(registry || {})),
    extensions: new Map([[brs.SupportedExtension.SceneGraph, './brs-sg.js']]),
  }, { debugToConsole: true, showStats: false });
  const zip = await (await fetch('app.zip')).arrayBuffer();
  brs.execute('signalbox.zip', zip, { clearDisplayOnExit: false, entryPoint: true }, deepLink ? new Map(Object.entries(deepLink)) : undefined);
};
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') { res.writeHead(200, { ...ISO, 'Content-Type': 'text/html' }); return res.end(PAGE); }
    if (url.pathname === '/app.zip') { res.writeHead(200, { ...ISO, 'Content-Type': 'application/zip' }); return res.end(await readFile(appZip)); }
    if (url.pathname.startsWith('/assets/common.zip')) { res.writeHead(200, { ...ISO, 'Content-Type': 'application/zip' }); return res.end(await readFile(assetsZip)); }
    const lib = /^\/(brs\.api\.js|brs\.worker\.js|brs-sg\.js)$/.exec(url.pathname);
    if (lib) { res.writeHead(200, { ...ISO, 'Content-Type': 'text/javascript' }); 
      let js = await readFile(libFile(lib[1]));
      // The simulator picks a sound's format from its file name; SignalBox's audio addresses have none (the test audio is MP3)
      if (lib[1] === 'brs.api.js') js = js.toString().replace('format:n,preload:t', 'format:n||"mp3",preload:t')
        .replace(/(\w+\[n\]\?\.seek\()e\)/, '$1e/1e3)') // and it hands milliseconds to a player that counts in seconds
        // A Roku says where a video is to the millisecond; the simulator rounds to whole seconds. So it hands over milliseconds instead.
        .replace(/(,Math\.round\(\w+\.currentTime)\)/, '$1*1e3)');
      if (lib[1] === 'brs-sg.js') js = js.toString().replace(/(this\._video\.setPosition\()(\w+)\)/, '$1$2<0?$2:$2/1e3)');
      return res.end(js);
    }
    // Everything else goes to SignalBox
    const body = req.method === 'POST' ? Buffer.concat(await (async () => { const c = []; for await (const x of req) c.push(x); return c; })()) : undefined;
    const headers = { ...req.headers };
    delete headers.host;
    delete headers.origin; // a real Roku sends no Origin; the browser running the simulator does
    const up = await fetch(target + req.url, { method: req.method, headers, body, redirect: 'manual' });
    const out = { ...ISO };
    up.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'connection'].includes(k)) out[k] = v; });
    const answer = Buffer.from(await up.arrayBuffer());
    // SB_HARNESS_LOG=1 prints what the app sends and gets back, one JSON line each, on stderr
    if (process.env.SB_HARNESS_LOG) console.error(JSON.stringify({ method: req.method, path: url.pathname, sent: body ? body.toString() : null, status: up.status, got: answer.toString().slice(0, 400) }));
    res.writeHead(up.status, out);
    res.end(answer);
  } catch (err) {
    res.writeHead(500); res.end(String(err));
  }
});
server.listen(Number(portArg) || 0, '127.0.0.1', () => console.log(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}` })));
