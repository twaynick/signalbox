"""Offline downloads: going on where they stopped, old downloads, and Android's background downloads.

Run: python3 tests/ui_offline.py [folder for screenshots]
"""
import json
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []
ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


def wait_js(page, expr, timeout=15000):
    """wait_for_function that works with the page's CSP (it doesn't allow eval)"""
    for _ in range(timeout // 100):
        if page.evaluate(expr):
            return
        page.wait_for_timeout(100)
    raise AssertionError(f"never true: {expr}")


def sign_in(page, base):
    page.goto(base)
    page.fill("#user", "mom")
    page.fill("#pw", "mom-password-1")
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_role("link", name="Library", exact=True).first).to_be_visible()
    wait_js(page, "navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)")


def pictures(ctx):
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())


# The server says the video is 5 pieces of 200 KB, so stopping halfway is easy to see
PIECE = 200_000
HOOK = """
(() => {
  if (!location.protocol.startsWith('http')) return;
  const real = window.fetch;
  window.asked = JSON.parse(sessionStorage.getItem('asked') || '[]');
  window.fetch = async (u, o) => {
    const url = new URL(String(u), location.origin);
    if (url.searchParams.has('part')) {
      const n = Number(url.searchParams.get('part'));
      window.asked.push(n); sessionStorage.setItem('asked', JSON.stringify(window.asked));
      if (n >= (window.failFrom ?? Infinity)) throw new TypeError('Failed to fetch');
      await new Promise((r) => setTimeout(r, window.slow ?? 0));
    }
    return real(u, o);
  };
})();
"""


def start(page, base, where, q="Small (480p)"):
    page.goto(base + where)
    page.get_by_role("button", name="Download", exact=True).click()
    dlg = page.get_by_role("dialog", name="Download for offline")
    dlg.get_by_text(q).click()
    dlg.get_by_role("button", name="Download").click()


def small_pieces(ctx, base, info):
    """Answers for movie 2 as if pieces were 200 KB. The rest of the server is real."""
    def ask(route):
        r = route.fetch()
        d = r.json()
        if d.get("state") == "ready":
            d["piece"] = PIECE
            d["v"] = info.get("v") or d["v"]
            info["size"] = d["size"]
        route.fulfill(response=r, json=d)

    def part(route):
        from urllib.parse import urlparse, parse_qs
        q = parse_qs(urlparse(route.request.url).query)
        info.setdefault("parts", []).append((q["part"][0], q["v"][0]))
        n = int(q["part"][0])
        if info.get("v") and q["v"][0] != info["v"]:
            return route.fulfill(status=409, json={"error": "That file has changed"})
        whole = info.get("whole") or route.fetch(url=route.request.url.split("?")[0] + "?height=480").body()
        info["whole"] = whole
        route.fulfill(status=200, headers={"Content-Type": "video/mp4"}, body=whole[n * PIECE:(n + 1) * PIECE])

    ctx.route(re.compile(r"/api/offline/movie/2(\?.*)?$"), ask)
    ctx.route(re.compile(r"/api/offline/movie/2/file\?"), part)


plays = "(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; })()"
proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
base = json.loads(proc.stdout.readline())["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        # ---------- Going on where it stopped (every browser, iPhones too) ----------
        ctx = b.new_context(viewport={"width": 390, "height": 844})
        pictures(ctx)
        info = {}
        small_pieces(ctx, base, info)
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.add_init_script(HOOK)
        sign_in(page, base)
        page.evaluate("window.failFrom = 2")
        page.evaluate("location.hash = '#/movie/2'")
        page.get_by_role("button", name="Download", exact=True).click()
        dlg = page.get_by_role("dialog", name="Download for offline")
        expect(dlg).to_contain_text("goes on when you're back")
        dlg.get_by_text("Small (480p)").click()
        dlg.get_by_role("button", name="Download").click()
        page.evaluate("location.hash = '#/offline'")
        expect(page.locator(".offjob")).to_contain_text("Waiting for the connection", timeout=15000)
        page.screenshot(path=str(OUT / "offline-paused.png"))
        count = -(-info["size"] // PIECE)
        check(count >= 3, f"enough pieces to tell ({count})")
        # The phone closes SignalBox; it's opened again later, and only the missing pieces are fetched
        page.evaluate("sessionStorage.removeItem('asked')")
        page.goto("about:blank")
        info["parts"] = []
        page.goto(base + "/#/offline")
        expect(page.locator(".offrow")).to_have_count(1, timeout=15000)
        check([int(n) for n, _ in info["parts"]] == list(range(2, count)), f"only the missing pieces were fetched ({info['parts']})")
        check(page.evaluate("localStorage.getItem('sb.offlineJobs')") == "[]", "nothing left to do")
        # What's kept is the same as the file, whole and in parts
        got = page.evaluate("fetch('/offline/movie-2.mp4').then((r) => r.arrayBuffer()).then((b) => crypto.subtle.digest('SHA-256', b)).then((d) => [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join(''))")
        import hashlib
        check(got == hashlib.sha256(info["whole"]).hexdigest(), "the pieces make the same file")
        for lo, hi in [(0, 1), (PIECE - 5, PIECE + 5), (PIECE * 2 - 1, PIECE * 2), (len(info["whole"]) - 7, len(info["whole"]) - 1), (10, None)]:
            r = page.evaluate("([lo, hi]) => fetch('/offline/movie-2.mp4', { headers: { Range: `bytes=${lo}-${hi ?? ''}` } }).then(async (r) => [r.status, r.headers.get('content-range'), [...new Uint8Array(await r.arrayBuffer())].length, [...new Uint8Array(await (await fetch('/offline/movie-2.mp4', { headers: { Range: `bytes=${lo}-${lo + 20}` } })).arrayBuffer())]])", [lo, hi])
            end = len(info["whole"]) - 1 if hi is None else hi
            check(r[0] == 206 and r[1] == f"bytes {lo}-{end}/{len(info['whole'])}" and r[2] == end - lo + 1 and bytes(r[3]) == info["whole"][lo:lo + 21], f"bytes {lo}-{hi}: {r[:3]}")
        check(page.evaluate("fetch('/offline/movie-2.mp4', { headers: { Range: 'bytes=999999999-' } }).then((r) => r.status)") == 416, "past the end: 416")
        ctx.set_offline(True)
        page.reload()
        page.locator(".offrow").get_by_role("link").click()
        wait_js(page, plays, timeout=20000)
        page.evaluate("document.querySelector('video').currentTime = 7")
        wait_js(page, "document.querySelector('video').currentTime > 7.3")
        check(True, "it plays and skips with no connection")
        # ---------- The title goes away by itself, like the device's own controls ----------
        shown = "getComputedStyle(document.querySelector('.offwatch .vtop')).opacity"
        page.evaluate("(() => { const v = document.querySelector('video'); v.loop = true; v.currentTime = 1; return v.play(); })()")
        wait_js(page, f"{shown} === '0'", timeout=8000)
        check(True, "the back arrow, title and Downloaded tag fade while it plays")
        at = page.evaluate("(() => { const r = document.querySelector('.offwatch .vbtn').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()")
        touch = ctx.new_cdp_session(page)
        touch.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": at[0], "y": at[1]}]})
        touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        wait_js(page, f"{shown} === '1'", timeout=2000)
        page.wait_for_timeout(300)
        check(page.locator(".offwatch").count() == 1, "a tap brings them back, and doesn't leave the video")
        wait_js(page, f"{shown} === '0'", timeout=8000)
        page.evaluate("document.querySelector('video').pause()")
        wait_js(page, f"{shown} === '1'", timeout=2000)
        page.wait_for_timeout(4600)
        check(page.evaluate(shown) == "1", "they stay while it's paused")
        page.locator(".offwatch .vbtn").click()
        expect(page.get_by_role("heading", name="Offline", exact=True)).to_be_visible()
        check(True, "Back still works")
        ctx.set_offline(False)
        page.goto("about:blank")
        page.goto(base + "/#/offline")
        # ---------- Delete after watching: off until it's turned on ----------
        watch_to = """async (part) => { const v = document.querySelector('video'); for (let i = 0; i < 100 && !(v.duration > 0); i++) await new Promise((r) => setTimeout(r, 100));
          v.pause(); await new Promise((r) => { v.onseeked = r; v.currentTime = v.duration * part; }); }"""
        expect(page.locator(".offrow")).to_have_count(1)
        def see(part):
            page.locator(".offrow").get_by_role("link").click()
            expect(page.locator(".offwatch video")).to_be_visible()
            page.wait_for_timeout(500)
            page.evaluate(watch_to, part)
            page.go_back()
            expect(page.get_by_role("heading", name="Offline", exact=True)).to_be_visible()
            page.wait_for_timeout(600)
        box = page.get_by_role("checkbox", name=re.compile("Delete after watching"))
        expect(box).not_to_be_checked()
        see(0.99)
        check(page.locator(".offrow").count() == 1, "watched to the end with the setting off: it stays")
        box.check()
        page.screenshot(path=str(OUT / "offline-delete-after.png"))
        page.wait_for_timeout(300)
        check(page.locator(".offrow").count() == 1, "turning it on deletes nothing by itself")
        see(0.5)
        check(page.locator(".offrow").count() == 1, "halfway: it stays")
        ctx.set_offline(True)
        page.reload()
        see(0.99)
        expect(page.locator(".offrow")).to_have_count(0)
        left = page.evaluate("caches.open('sb-offline').then((c) => c.keys()).then((k) => k.length)")
        check(left == 0, f"watched to the end with no connection: gone ({left})")
        ctx.set_offline(False)
        page.evaluate("localStorage.setItem('sb.offlineWatched', '0')")
        page.goto("about:blank")
        page.goto(base + "/#/movie/2")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        expect(page.locator(".toast").filter(has_text="ready to watch offline")).to_be_visible(timeout=20000)
        page.evaluate("location.hash = '#/offline'")

        # An episode whose number starts the same stays when this one is deleted
        expect(page.locator(".offrow")).to_have_count(1)
        page.wait_for_timeout(1000)  # the tidying at the start is done
        page.evaluate("caches.open('sb-offline').then((c) => c.put('/offline/movie-22.mp4/0', new Response('x')))")
        page.get_by_role("button", name=re.compile("^Delete Paddington")).click()
        expect(page.locator(".offrow")).to_have_count(0)
        left = page.evaluate("caches.open('sb-offline').then((c) => c.keys()).then((k) => k.map((x) => new URL(x.url).pathname))")
        check(left == ["/offline/movie-22.mp4/0"], f"deleting takes all of it, and nothing else ({left})")

        # ---------- The file on the server changed halfway: start over ----------
        info.update(v="one")
        page.evaluate("window.failFrom = 2")
        page.evaluate("location.hash = '#/movie/2'")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        expect(page.locator(".dbtns [data-offline]")).to_have_attribute("aria-label", re.compile("Paused"), timeout=15000)
        info.update(v="two", parts=[])
        page.evaluate("window.failFrom = undefined; window.dispatchEvent(new Event('online'))")
        expect(page.locator(".dbtns [data-offline]")).to_have_attribute("aria-label", "Downloaded", timeout=20000)
        check([p for p in info["parts"] if p[1] == "two"] == [(str(n), "two") for n in range(count)], f"a changed file starts over ({info['parts']})")
        page.evaluate("location.hash = '#/offline'")
        page.get_by_role("button", name=re.compile("^Delete Paddington")).click()
        expect(page.locator(".offrow")).to_have_count(0)

        # ---------- Stop, and two tabs ----------
        page.evaluate("window.slow = 1500")
        page.evaluate("location.hash = '#/movie/2'")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        page.evaluate("location.hash = '#/offline'")
        expect(page.locator(".offjob")).to_contain_text("Saving to this device", timeout=15000)
        two = ctx.new_page()
        two.goto(base + "/#/offline")
        expect(two.locator(".offjob")).to_contain_text("Waiting")
        two.get_by_role("button", name="Stop", exact=True).click()
        expect(page.locator(".offjob")).to_have_count(0, timeout=15000)
        page.wait_for_timeout(500)
        left = page.evaluate("caches.open('sb-offline').then((c) => c.keys()).then((k) => k.map((x) => new URL(x.url).pathname))")
        check(left in ([], ["/offline/movie-22.mp4/0"]), f"Stop in another tab stops it here, and cleans up ({left})")
        two.close()

        # ---------- Stopped while SignalBox closes: it doesn't come back, and its pieces go ----------
        page.evaluate("location.hash = '#/movie/2'")
        page.evaluate("window.slow = 600")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        page.evaluate("location.hash = '#/offline'")
        expect(page.locator(".offjob")).to_contain_text(re.compile("[1-9][0-9]%"), timeout=15000)
        page.evaluate("[...document.querySelectorAll('.offjob button')][0].click(); location.reload()")
        page.wait_for_timeout(2500)
        expect(page.locator(".offjob")).to_have_count(0)
        left = page.evaluate("caches.open('sb-offline').then((c) => c.keys()).then((k) => k.length)")
        check(left == 0, f"stopped while closing: nothing left behind ({left})")

        # ---------- Stop while the server converts: the server hears it, and the next size is asked for by the same device ----------
        sent = []
        def converting(route):
            if route.request.method == "POST":
                sent.append(route.request.post_data_json)
            route.fulfill(json={"state": "queued", "pct": 0, "ahead": 1})
        ctx.route(re.compile(r"/api/offline/movie/6(\?.*)?$"), converting)
        for q in ["Best (1080p)", "Small (480p)"]:
            page.evaluate("location.hash = '#/movie/6'")
            page.get_by_role("button", name="Download", exact=True).click()
            dlg = page.get_by_role("dialog", name="Download for offline")
            dlg.get_by_text(q).click()
            dlg.get_by_role("button", name="Download").click()
            page.evaluate("location.hash = '#/offline'")
            expect(page.locator(".offjob")).to_contain_text("1 video before it")
            page.screenshot(path=str(OUT / "offline-turn.png"))
            page.get_by_role("button", name="Stop", exact=True).click()
            expect(page.locator(".offjob")).to_have_count(0)
        page.wait_for_timeout(300)
        what = [(x["height"], x.get("drop", False)) for x in sent]
        check(what == [(1080, False), (1080, True), (480, False), (480, True)], f"Stop reaches the server ({what})")
        check(len({x["me"] for x in sent}) == 1 and len(sent[0]["me"]) == 24, "always as the same device")

        # ---------- Nothing disappears by itself ----------
        ctx.unroute(re.compile(r"/api/offline/movie/6(\?.*)?$"))
        say = {"n": 0, "again": []}
        def rough(route):
            say["n"] += 1
            if route.request.method == "POST" and not route.request.post_data_json.get("drop"):
                say["again"].append(route.request.post_data_json.get("again", False))
            if say.get("bad"):
                return route.fulfill(json={"state": "failed", "error": say["bad"]})
            if say["n"] in (2, 3):  # what an older server said when Sonarr was slow for a moment
                return route.fulfill(status=404, json={"error": "There's no file for that yet."})
            route.fulfill(json={"state": "converting", "pct": 40, "speed": 2.0, "left": 300})
        ctx.route(re.compile(r"/api/offline/movie/6(\?.*)?$"), rough)
        page.evaluate("location.hash = '#/movie/6'")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        page.evaluate("location.hash = '#/offline'")
        expect(page.locator(".offjob")).to_contain_text("There's no file for that yet", timeout=10000)
        expect(page.locator(".offjob")).to_contain_text("Converting on the server · 40%", timeout=15000)
        check(True, "a wrong answer in between doesn't end the download")
        say["bad"] = "Converting didn't work: No space left on device"
        expect(page.locator(".offjob")).to_contain_text("This download didn't work", timeout=10000)
        page.screenshot(path=str(OUT / "offline-failed.png"))
        page.reload()
        expect(page.locator(".offjob")).to_contain_text("No space left on device")
        check(True, "one that can't be done stays, with the reason, also after opening SignalBox again")
        say["bad"] = None
        page.get_by_role("button", name="Try again").click()
        expect(page.locator(".offjob")).to_contain_text("Converting on the server · 40%", timeout=10000)
        check(say["again"][0] is True and say["again"][-1] is True, f"pressing Download or Try again starts a failed one over ({say['again']})")
        say["bad"] = "Nope"
        page.get_by_role("button", name="Remove", exact=True).click(timeout=10000)
        expect(page.locator(".offjob")).to_have_count(0)
        page.reload()
        page.wait_for_timeout(700)
        check(page.locator(".offjob").count() == 0, "Remove takes it away for good")

        # ---------- Saved before 0.104.0: one whole file ----------
        page.evaluate("""async () => {
          const body = await (await fetch('/api/offline/movie/5/file?height=480').catch(() => null) || new Response('')).blob();
          const c = await caches.open('sb-offline');
          await c.put('/offline/movie-9.mp4', new Response('0123456789', { headers: { 'Content-Type': 'video/mp4' } }));
        }""")
        old = page.evaluate("fetch('/offline/movie-9.mp4', { headers: { Range: 'bytes=2-4' } }).then(async (r) => [r.status, await r.text()])")
        check(old == [206, "234"], f"older downloads still play ({old})")
        check(not errs, f"no errors {errs}")
        ctx.close()

        # ---------- Android: Chrome fetches the pieces itself ----------
        # A pretend Background Fetch: the page asks, and the test plays Chrome's part by calling sw.js's own handler
        ctx = b.new_context(viewport={"width": 390, "height": 844}, user_agent=ANDROID)
        pictures(ctx)
        info = {}
        small_pieces(ctx, base, info)
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.add_init_script(HOOK + """
          if (location.protocol.startsWith('http')) {
          window.BackgroundFetchManager = window.BackgroundFetchManager || function () {};
          const bfs = new Map();
          window.bfs = bfs;
          const mgr = {
            get: async (id) => { const s = sessionStorage.getItem('bf'); if (!bfs.has(id) && s === id) bfs.set(id, make(id)); return bfs.get(id); },
            fetch: async (id, reqs, o) => { if (window.bfNo) throw new TypeError('not allowed'); window.bfAsked = { id, urls: reqs.map((r) => r.url), title: o.title, total: o.downloadTotal }; sessionStorage.setItem('bf', id); bfs.set(id, make(id)); return bfs.get(id); },
          };
          function make(id) { const t = new EventTarget(); return Object.assign(t, { id, downloaded: 0, result: '', abort: async () => { t.result = 'failure'; bfs.delete(id); sessionStorage.removeItem('bf'); return true; } }); }
          Object.defineProperty(ServiceWorkerRegistration.prototype, 'backgroundFetch', { get: () => mgr, configurable: true });
          }
        """)
        sign_in(page, base)
        start(page, base, "/#/movie/2")
        wait_js(page, "window.bfAsked")
        asked = page.evaluate("window.bfAsked")
        check(asked["title"] == "Paddington in Peru" and asked["total"] == info["size"] and len(asked["urls"]) == -(-info["size"] // PIECE), f"Chrome gets every piece to fetch ({asked['title']}, {asked['total']})")
        check(page.evaluate("window.asked").__len__() == 0, "the page fetches nothing itself")
        page.evaluate("[...bfs.values()][0].downloaded = 400000")
        page.evaluate("location.hash = '#/offline'")
        expect(page.locator(".offjob .offmore")).to_contain_text("391 KB of", timeout=5000)
        # SignalBox is closed. Chrome finishes, and wakes sw.js, which keeps the pieces
        sw = ctx.service_workers[0]
        page.goto("about:blank")
        whole = page.request.get(base + "/api/offline/movie/2/file?height=480").body()
        finish = """async ([id, urls, whole, piece, result]) => {
          const bytes = Uint8Array.from(atob(whole), (c) => c.charCodeAt(0));
          const recs = urls.map((u, i) => ({ request: new Request(u), responseReady: result === 'failure' && i > 0 ? Promise.reject(new Error('no')) : Promise.resolve(new Response(bytes.slice(i * piece, (i + 1) * piece))) }));
          recs.forEach((r) => r.responseReady.catch(() => {}));
          let title; await keepPieces({ registration: { id, failureReason: '', matchAll: async () => recs }, updateUI: async (o) => { title = o.title; } }, result); return title;
        }"""
        import base64
        title = sw.evaluate(finish, [asked["id"], asked["urls"], base64.b64encode(whole).decode(), PIECE, "success"])
        check(title == "Paddington in Peru is ready to watch offline", f"Android's notification says it's ready ({title})")
        # On the plane: no connection at all, and it's there
        ctx.set_offline(True)
        page.goto(base + "/")
        page.evaluate("sessionStorage.removeItem('bf')")
        expect(page.locator(".offrow")).to_have_count(1, timeout=15000)
        page.locator(".offrow").get_by_role("link").click()
        wait_js(page, plays, timeout=20000)
        check(True, "finished in the background, plays with no connection")
        ctx.set_offline(False)
        page.goto("about:blank")
        page.goto(base + "/#/offline")
        page.get_by_role("button", name=re.compile("^Delete Paddington")).click()
        expect(page.locator(".offrow")).to_have_count(0)

        # Chrome gives up halfway: the page fetches the rest
        page.evaluate("window.bfAsked = null; window.asked = []")
        page.evaluate("location.hash = '#/movie/2'")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        wait_js(page, "window.bfAsked")
        asked = page.evaluate("window.bfAsked")
        sw = ctx.service_workers[0]
        sw.evaluate(finish, [asked["id"], asked["urls"], base64.b64encode(whole).decode(), PIECE, "failure"])
        page.evaluate("() => { const f = [...bfs.values()].pop(); f.result = 'failure'; bfs.clear(); sessionStorage.removeItem('bf'); f.dispatchEvent(new Event('progress')); }")
        expect(page.locator(".toast").filter(has_text="ready to watch offline")).to_be_visible(timeout=20000)
        check(sorted(page.evaluate("window.asked")) == list(range(1, len(asked["urls"]))), f"the page fetched what was missing ({page.evaluate('window.asked')})")
        page.evaluate("location.hash = '#/offline'")
        page.get_by_role("button", name=re.compile("^Delete Paddington")).click()
        expect(page.locator(".offrow")).to_have_count(0)

        # Stopped from Android's notification
        page.evaluate("window.bfAsked = null")
        page.evaluate("location.hash = '#/movie/2'")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        wait_js(page, "window.bfAsked")
        asked = page.evaluate("window.bfAsked")
        sw.evaluate(finish, [asked["id"], [], "", PIECE, "aborted"])
        page.evaluate("() => { const f = [...bfs.values()].pop(); f.result = 'failure'; bfs.clear(); sessionStorage.removeItem('bf'); f.dispatchEvent(new Event('progress')); }")
        expect(page.locator(".dbtns [data-offline]")).to_have_attribute("aria-label", "Download", timeout=15000)
        page.wait_for_timeout(500)
        left = page.evaluate("caches.open('sb-offline').then((c) => c.keys()).then((k) => k.map((x) => new URL(x.url).pathname))")
        check(left == [], f"stopped from the notification: gone here too ({left})")

        # Not allowed to download in the background: the page does it
        page.evaluate("window.bfNo = true; window.asked = []")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        expect(page.locator(".dbtns [data-offline]")).to_have_attribute("aria-label", "Downloaded", timeout=20000)
        check(len(page.evaluate("window.asked")) == len(asked["urls"]), "without permission, the page downloads it")
        check(not errs, f"Android: no errors {errs}")
        ctx.close()
        b.close()
finally:
    proc.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
