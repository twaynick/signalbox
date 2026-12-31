"""Your place in a downloaded video: kept with no connection, sent when it's back, and the newest place wins.

Run: python3 tests/ui_offline_place.py [folder for screenshots]
"""
import base64
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok:
        failures.append(what)


def until(page, fn, timeout=8000):
    for _ in range(timeout // 100):
        if fn():
            return True
        page.wait_for_timeout(100)
    return False


# A real five-minute video (tiny), so there's something to be halfway in
clip = Path(tempfile.mkdtemp()) / "clip.mp4"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=navy:s=160x90:r=5:d=300", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "10", "-movflags", "+faststart", str(clip)], check=True)
CLIP = base64.b64encode(clip.read_bytes()).decode()

SAVE = """async ([clip, ids]) => {
  const bytes = Uint8Array.from(atob(clip), (c) => c.charCodeAt(0));
  const c = await caches.open('sb-offline');
  for (const id of ids) await c.put(`/offline/movie-${id}.mp4`, new Response(bytes, { headers: { 'Content-Type': 'video/mp4' } }));
  localStorage.setItem('sb.offline', JSON.stringify(ids.map((id) => ({ kind: 'movie', id, title: `Movie ${id}`, sub: '2024', height: 480, size: bytes.length, duration: 300, subs: [], savedAt: Date.now() - id }))));
}"""
AT = "(() => { const v = document.querySelector('.offwatch video'); return v && v.readyState > 0 && !v.seeking ? v.currentTime : -1; })()"

proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
base = json.loads(proc.stdout.readline())["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        def person(user, pw_):
            """Another screen of theirs, talking to the server directly"""
            c = b.new_context()
            r = c.request.post(base + "/api/login", headers={"X-SignalBox": "1"}, data={"username": user, "password": pw_})
            assert r.ok
            def post(path, body):
                r = c.request.post(base + path, headers={"X-SignalBox": "1"}, data=body)
                assert r.ok, r.text()
                return r.json()
            def place(id):
                return c.request.get(base + f"/api/library/movie/{id}").json().get("progress")
            return post, place

        tv, on_server = person("mom", "mom-password-1")

        def phone(user="mom", pw_="mom-password-1", ids=(2, 5, 6)):
            ctx = b.new_context(viewport={"width": 390, "height": 844})
            ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
            page = ctx.new_page()
            page.errs = []
            page.on("pageerror", lambda e: page.errs.append(str(e)))
            page.goto(base)
            sign_in(page, user, pw_)
            page.evaluate("navigator.serviceWorker.ready.then(() => true)")
            page.wait_for_timeout(800)
            page.evaluate(SAVE, [CLIP, list(ids)])
            return ctx, page

        def sign_in(page, user, pw_):
            page.fill("#user", user)
            page.fill("#pw", pw_)
            page.get_by_role("button", name="Sign in").click()
            expect(page.get_by_role("link", name="Library", exact=True).first).to_be_visible()

        def gone(ctx, page):
            """No connection, and SignalBox opened again"""
            ctx.set_offline(True)
            page.reload()
            expect(page.get_by_text("You're offline.")).to_be_visible()

        def open_video(page, id):
            page.evaluate(f"location.hash = '#/offline/movie/{id}'")
            until(page, lambda: page.evaluate(AT) >= 0)
            page.wait_for_timeout(400)
            return page.evaluate(AT)

        def watch_to(page, id, sec, close=True):
            open_video(page, id)
            page.evaluate("(s) => { const v = document.querySelector('.offwatch video'); v.pause(); v.currentTime = s; }", sec)
            page.wait_for_timeout(300)
            page.evaluate("document.querySelector('.offwatch video').play()")
            page.wait_for_timeout(300)
            page.evaluate("document.querySelector('.offwatch video').pause()")
            page.wait_for_timeout(200)
            if close:
                page.evaluate("location.hash = '#/offline'")
                page.wait_for_timeout(300)

        near = lambda p, sec: bool(p) and not p["done"] and abs(p["pos"] - sec) < 4

        # ---------- 1. It's sent when the connection comes back, without closing SignalBox ----------
        ctx, page = phone()
        gone(ctx, page)
        watch_to(page, 2, 150)
        ctx.set_offline(False)
        check(until(page, lambda: near(on_server(2), 150)), f"half watched offline, back online: it's on the server without reopening ({on_server(2)})")
        check(until(page, lambda: page.get_by_role("link", name="Library", exact=True).count() > 0), "SignalBox leaves offline mode by itself")
        expect(page.locator(".offrow")).to_have_count(3)

        # ---------- 2. The download goes on from the place, also once it's been sent ----------
        page.goto("about:blank")
        page.goto(base + "/#/offline")
        expect(page.locator(".offrow")).to_have_count(3)
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "offline-places.png"))
        got = open_video(page, 2)
        check(abs(got - 150) < 5, f"sent, then played again: goes on at 150 s ({got})")
        page.evaluate("location.hash = '#/offline'")
        page.wait_for_timeout(300)

        # ...and from where another screen got to
        tv("/api/progress", {"key": "movie:2", "pos": 220, "dur": 300})
        page.goto("about:blank")
        page.goto(base + "/#/offline")
        page.wait_for_timeout(1000)
        gone(ctx, page)
        got = open_video(page, 2)
        check(abs(got - 220) < 5, f"watched further on the TV, then no connection: goes on at 220 s ({got})")
        page.evaluate("location.hash = '#/offline'")
        page.wait_for_timeout(300)

        # ---------- 3. The newest place wins ----------
        watch_to(page, 5, 100)
        page.wait_for_timeout(1500)
        tv("/api/progress", {"key": "movie:5", "pos": 200, "dur": 300})
        ctx.set_offline(False)
        page.goto("about:blank")
        page.goto(base + "/#/offline")
        page.wait_for_timeout(1500)
        check(near(on_server(5), 200), f"100 s offline, then 200 s on the TV: stays 200 ({on_server(5)})")
        # Finished on the TV after that
        gone(ctx, page)
        watch_to(page, 6, 120)
        page.wait_for_timeout(1200)
        tv("/api/progress", {"key": "movie:6", "pos": 299, "dur": 300})
        ctx.set_offline(False)
        page.goto("about:blank")
        page.goto(base + "/#/offline")
        page.wait_for_timeout(1500)
        check((on_server(6) or {}).get("done"), f"finished on the TV since: stays watched ({on_server(6)})")
        # Only opened, not watched: the newer place on the TV stays
        tv("/api/progress", {"key": "movie:5", "pos": 60, "dur": 300})
        page.goto("about:blank")
        page.goto(base + "/#/offline")
        page.wait_for_timeout(1000)
        gone(ctx, page)
        tv("/api/progress", {"key": "movie:5", "pos": 240, "dur": 300})
        page.wait_for_timeout(300)
        open_video(page, 5)
        page.evaluate("document.querySelector('.offwatch video').pause()")
        page.evaluate("location.hash = '#/offline'")
        page.wait_for_timeout(300)
        ctx.set_offline(False)
        until(page, lambda: page.get_by_role("link", name="Library", exact=True).count() > 0)
        page.wait_for_timeout(800)
        check(near(on_server(5), 240), f"opened for a moment offline: the TV's place stays ({on_server(5)})")

        # ---------- 4. A video that's playing isn't interrupted when the connection comes back ----------
        gone(ctx, page)
        watch_to(page, 5, 170, close=False)
        page.evaluate("document.querySelector('.offwatch video').play()")
        page.evaluate("window.same = document.querySelector('.offwatch video')")
        ctx.set_offline(False)
        check(until(page, lambda: near(on_server(5), 170)), f"sent while it plays ({on_server(5)})")
        page.wait_for_timeout(1000)
        check(page.evaluate("window.same.isConnected && !window.same.paused"), "and the video plays on")
        page.evaluate("location.hash = '#/offline'")
        check(until(page, lambda: page.get_by_role("link", name="Library", exact=True).count() > 0), "offline mode ends once the video is closed")

        # ---------- 5. The connection goes and comes back while SignalBox stays open ----------
        page.wait_for_timeout(500)
        ctx.set_offline(True)
        watch_to(page, 6, 90)
        check(not near(on_server(6), 90), "nothing sent yet")
        ctx.set_offline(False)
        check(until(page, lambda: near(on_server(6), 90)), f"lost and found again without offline mode ({on_server(6)})")

        # ---------- 6. A wrong clock on the phone ----------
        for hours in (-5, 5):
            tv("/api/progress", {"key": "movie:6", "pos": 40, "dur": 300})
            page.wait_for_timeout(300)
            c2, p2 = phone()
            c2.add_init_script(f"(() => {{ const real = Date.now; Date.now = () => real() + {hours} * 3600e3; }})()")
            gone(c2, p2)
            watch_to(p2, 6, 130)
            c2.set_offline(False)
            check(until(p2, lambda: near(on_server(6), 130)), f"phone's clock {hours} hours off: its newer place counts ({on_server(6)})")
            until(p2, lambda: p2.get_by_role("link", name="Library", exact=True).count() > 0)
            gone(c2, p2)
            watch_to(p2, 6, 180)
            p2.wait_for_timeout(1200)
            tv("/api/progress", {"key": "movie:6", "pos": 250, "dur": 300})
            c2.set_offline(False)
            p2.wait_for_timeout(2000)
            check(near(on_server(6), 250), f"phone's clock {hours} hours off: the TV's newer place stays ({on_server(6)})")
            c2.close()

        # ---------- 7. One place the server refuses, a server in trouble, and Wi-Fi that wants you to sign in ----------
        until(page, lambda: page.get_by_role("link", name="Library", exact=True).count() > 0)
        me = page.request.get(base + "/api/me").json()["user"]["id"]
        gone(ctx, page)
        page.evaluate("(me) => localStorage.setItem('sb.offlinePos', JSON.stringify({ [`${me}/nonsense:1`]: { pos: 5, dur: 300, at: Date.now() } }))", me)
        watch_to(page, 2, 77)
        ctx.route("**/api/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<h1>Welcome to Airport Wi-Fi</h1>"))
        ctx.set_offline(False)
        page.wait_for_timeout(1500)
        kept = page.evaluate("Object.entries(JSON.parse(localStorage.getItem('sb.offlinePos'))).filter(([k, v]) => k.endsWith('movie:2') && !v.sent).length")
        check(kept == 1, "a Wi-Fi sign-in page isn't taken for the server: the place is kept")
        page.reload()
        expect(page.locator(".offrow")).to_have_count(3)
        check(True, "and the downloads still open")
        ctx.unroute("**/api/**")
        page.evaluate("window.dispatchEvent(new Event('online'))")
        check(until(page, lambda: near(on_server(2), 77)), f"a refused one doesn't block the next ({on_server(2)})")
        until(page, lambda: page.get_by_role("link", name="Library", exact=True).count() > 0)

        # ---------- 8. A place that's saved while another is being sent ----------
        gone(ctx, page)
        watch_to(page, 2, 110)
        page.evaluate("""(k) => { const real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o);
          if (String(u) === '/api/progress' && !window.did) { window.did = 1; const q = JSON.parse(localStorage.getItem('sb.offlinePos')); q[k] = { pos: 199, dur: 300, at: Date.now() }; localStorage.setItem('sb.offlinePos', JSON.stringify(q)); }
          return r; }; }""", f"{me}/movie:2")
        ctx.set_offline(False)
        check(until(page, lambda: near(on_server(2), 199)), f"one saved while sending isn't lost ({on_server(2)})")

        # ---------- 9. Signed out meanwhile, and two people on one phone ----------
        until(page, lambda: page.get_by_role("link", name="Library", exact=True).count() > 0)
        gone(ctx, page)
        watch_to(page, 5, 66)
        ctx.clear_cookies()
        ctx.set_offline(False)
        expect(page.get_by_text("you were signed out")).to_be_visible(timeout=8000)
        page.screenshot(path=str(OUT / "offline-signed-out.png"))
        check(open_video(page, 5) > 60, "signed out: the downloads still play")
        page.evaluate("location.hash = '#/offline'")
        expect(page.get_by_role("button", name="Sign in")).to_be_visible(timeout=8000)
        page.get_by_role("button", name="Sign in").click()
        sign_in(page, "jake", "jake-password-1")
        page.wait_for_timeout(1200)
        post, jakes = person("jake", "jake-password-1")
        check(not jakes(5) and not near(on_server(5), 66), f"someone else signs in: they don't get the place ({jakes(5)})")
        page.evaluate("location.hash = '#/offline'")
        page.wait_for_timeout(500)
        got = open_video(page, 5)
        check(got < 5, f"and the download starts at the beginning for them ({got})")
        ctx.clear_cookies()
        page.goto("about:blank")
        page.goto(base)
        sign_in(page, "mom", "mom-password-1")
        check(until(page, lambda: near(on_server(5), 66)), f"it's sent once they're back ({on_server(5)})")

        # ---------- 10. A place from before this version ----------
        gone(ctx, page)
        page.evaluate("localStorage.setItem('sb.offlinePos', JSON.stringify({ 'movie:2': { pos: 144, dur: 300, at: Date.now() } }))")
        got = open_video(page, 2)
        check(abs(got - 144) < 5, f"a place saved by an older version still counts ({got})")
        page.evaluate("location.hash = '#/offline'")
        ctx.set_offline(False)
        check(until(page, lambda: near(on_server(2), 144)), f"and is sent ({on_server(2)})")
        check(not page.errs, f"no errors {page.errs}")
        ctx.close()
        b.close()
finally:
    proc.terminate()

print(f"{len(failures)} failures")
sys.exit(1 if failures else 0)
