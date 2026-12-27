"""Drive the SignalBox Roku app in the brs-engine simulator against the dev server, with pretend artwork.

Put this file at tests/roku/drive.py. Needs: python3 with playwright + pillow, and a folder with
`npm i brs-engine brs-scenegraph brighterscript` (set SB_ROKU_MODULES to its node_modules, default /tmp/bsc/node_modules).

    from drive import TV
    tv = TV()                 # starts tests/dev.js with SB_MOCK_ART=1, links a TV as "tanner", starts the app
    tv.wait(14)               # ALWAYS wait with tv.wait / tv.key, never time.sleep (see below)
    tv.key('left'); tv.key('down'); tv.key('select', wait=3)
    tv.shot('menu')           # screenshot to tests/roku/out/menu.png
    print(tv.reqs, tv.errors())
    tv.close()

Why never time.sleep: the simulator loads images with synchronous requests from a worker, and the
pretend TMDB pictures are answered by a Playwright route in this process. Playwright only answers
while one of its own calls is running, so a plain sleep freezes the app on the first poster.
"""
import json, zipfile, subprocess, time, urllib.request, os, threading, io, hashlib, re
from urllib.parse import parse_qs, urlsplit
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont
from playwright.sync_api import sync_playwright

import pathlib
REPO = str(pathlib.Path(__file__).resolve().parents[2])
OUT = os.path.join(REPO, 'tests', 'roku', 'out')
MODULES = os.environ.get('SB_ROKU_MODULES', '/tmp/bsc/node_modules')
os.makedirs(OUT, exist_ok=True)
FONT = os.path.join(REPO, 'roku', 'fonts', 'Exo2-ExtraBold.ttf')


_ART = {}
def art_png(name):
    if name in _ART: return _ART[name]
    _ART[name] = _art(name)
    return _ART[name]

def _art(name):
    kind = 'poster'
    if 'fanart' in name: kind = 'fanart'
    elif 'still' in name: kind = 'still'
    elif 'person' in name: kind = 'person'
    w, h = {'poster': (500, 750), 'fanart': (1280, 720), 'still': (500, 281), 'person': (185, 278)}[kind]
    hsh = hashlib.md5(name.encode()).digest()
    c1 = (40 + hsh[0] % 160, 40 + hsh[1] % 120, 60 + hsh[2] % 160)
    c2 = (hsh[3] % 60, hsh[4] % 60, 40 + hsh[5] % 80)
    im = Image.new('RGB', (w, h), c1)
    d = ImageDraw.Draw(im)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3)))
    label = re.sub(r'^mock-', '', name).replace('.jpg', '').replace('-', ' ').upper()
    f = ImageFont.truetype(FONT, max(16, w // 12))
    d.text((w // 14, h // 2 - w // 12), label, font=f, fill=(255, 255, 255))
    b = io.BytesIO(); im.save(b, 'JPEG', quality=80); return b.getvalue()


def strip_png(url):
    """What /api/tv/glass.png answers, from the made-up picture (the real one is fetched by the server, which has no internet here)."""
    q = parse_qs(urlsplit(url).query)
    w = int(q['w'][0]) // 4
    im = Image.open(io.BytesIO(art_png(q['src'][0].rsplit('/', 1)[1]))).convert('RGB').resize((480, 270))
    im = ImageEnhance.Color(im.filter(ImageFilter.GaussianBlur(7.5))).enhance(1.6).crop((3, 7, 3 + w, 7 + 256))
    out = io.BytesIO()
    im.save(out, 'PNG')
    return out.getvalue()


class TV:
    def __init__(self, user='tanner', pw='correct-horse-battery', edits=None):
        """edits: { file in the app: [(old, new)] }, to make long waits short in a test"""
        env = dict(os.environ, SB_MOCK_ART='1')
        self.dev = subprocess.Popen(['node', 'tests/dev.js'], cwd=REPO, stdout=subprocess.PIPE, text=True, env=env)
        self.base = json.loads(self.dev.stdout.readline())['base']
        subprocess.run(['bash', 'roku/package.sh'], cwd=REPO, check=True, capture_output=True)
        if edits: self._edit(edits)
        self.h = subprocess.Popen(['node', 'tests/roku/harness.mjs', self.base, MODULES, 'dist/signalbox-roku.zip', '0'], cwd=REPO, stdout=subprocess.PIPE, text=True)
        self.url = json.loads(self.h.stdout.readline())['url']
        tok = self._pair(user, pw)
        self.p = sync_playwright().start()
        self.b = self.p.chromium.launch()
        self.pg = self.b.new_page(viewport={'width': 1920, 'height': 1080})
        self.logs = []
        self.pg.on('console', lambda m: self.logs.append(m.text))
        self.reqs = []
        self.pg.on('response', lambda r: self.reqs.append(f"{r.status} {r.url.split('/api/')[-1][:80]}") if '/api/' in r.url else None)
        self.pg.route('https://image.tmdb.org/**', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=art_png(r.request.url.rsplit('/', 1)[1])))
        self.pg.route('**/api/tv/glass.png*', lambda r: r.fulfill(status=200, content_type='image/png', headers={'Access-Control-Allow-Origin': '*'}, body=strip_png(r.request.url)))
        self.pg.route('https://static.tvmaze.com/**', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=art_png(r.request.url.rsplit('/', 1)[1])))
        self.pg.goto(self.url)
        reg = {'sbdev.signalbox.server': self.url, 'sbdev.signalbox.token': tok['token'], 'sbdev.signalbox.mediaKey': tok['mediaKey'], 'sbdev.signalbox.shared': '0'}
        self.pg.evaluate("(r)=>{for(const [k,v] of Object.entries(r)) localStorage.setItem(k,v)}", reg)
        self.pg.reload()
        self.pg.evaluate("()=>start({})")

    def _edit(self, edits):
        path = os.path.join(REPO, 'dist', 'signalbox-roku.zip')
        with zipfile.ZipFile(path) as z:
            files = {n: z.read(n) for n in z.namelist() if not n.endswith('/')}
        for name, pairs in edits.items():
            text = files[name].decode()
            for old, new in pairs:
                assert old in text, f'{old!r} is not in {name}'
                text = text.replace(old, new)
            files[name] = text.encode()
        with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
            for n, body in files.items(): z.writestr(n, body)

    def _call(self, path, body=None, cookie=None):
        h = {'Content-Type': 'application/json', 'X-SignalBox': '1'}
        if cookie: h['Cookie'] = cookie
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method='POST' if body is not None else 'GET')
        r = urllib.request.urlopen(req)
        return json.loads(r.read()), r.headers.get('Set-Cookie')

    def _pair(self, user, pw):
        start, _ = self._call('/api/tv/pair/start', {'deviceName': 'Living Room TV'})
        _, ck = self._call('/api/login', {'username': user, 'password': pw})
        self._call('/api/tvs/link', {'code': start['code']}, ck.split(';')[0])
        got, _ = self._call('/api/tv/pair/poll', {'pairId': start['pairId'], 'poll': start['poll']})
        return got

    def key(self, k, n=1, wait=0.6):
        for _ in range(n):
            self.pg.evaluate("(k)=>brs.sendKeyPress(k)", k)
            self.pg.wait_for_timeout(int(wait * 1000))

    def wait(self, s):
        self.pg.wait_for_timeout(int(s * 1000))

    def shot(self, name):
        self.pg.screenshot(path=f'{OUT}/{name}.png')

    def errors(self):
        return [l[:300] for l in self.logs if any(w in l.lower() for w in ('error', 'crash', 'warning', 'invalid', 'mismatch', 'not found'))]

    def close(self):
        try:
            self.b.close(); self.p.stop()
        finally:
            self.h.terminate(); self.dev.terminate()
