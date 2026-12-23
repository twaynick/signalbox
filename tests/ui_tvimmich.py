"""Browser check for the Immich library on the TV web app: turning it on for a TV, looking around, the viewer.

Run:  python3 tests/ui_tvimmich.py [out-dir]      (TV_OLD=1: as an older TV draws it)
"""
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests" / "roku"))
from drive import art_png  # noqa: E402

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_ART="1"))
base = json.loads(proc.stdout.readline())["base"]


def post(path, body, **headers):
    r = urllib.request.urlopen(urllib.request.Request(base + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "X-SignalBox": "1", **headers}))
    return json.loads(r.read()), (r.headers.get("Set-Cookie") or "").split(";")[0]


errs = []
try:
    _, cookie = post("/api/login", {"username": "tanner", "password": "correct-horse-battery"})

    def link(name, shared):
        s, _ = post("/api/tv/pair/start", {"deviceName": name})
        post("/api/tvs/link", {"code": s["code"], "shared": shared}, Cookie=cookie)
        return post("/api/tv/pair/poll", {"pairId": s["pairId"], "poll": s["poll"]})[0]

    bedroom = link("Bedroom TV", False)
    link("Living Room TV", True)
    post("/api/tv/welcome", {}, Authorization=f"Bearer {bedroom['token']}")
    post("/api/tv/avatar", {"avatar": "fox"}, Authorization=f"Bearer {bedroom['token']}")

    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        def context(w, h):
            ctx = b.new_context(viewport={"width": w, "height": h})
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            return ctx

        def watch(page):
            page.on("console", lambda m: errs.append(f"console: {m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
            return page

        tv = context(1280, 720)
        saved = json.dumps({x: bedroom[x] for x in ("token", "mediaKey", "shared", "name")})
        tv.add_init_script(f"localStorage.setItem('sbtv', {json.dumps(saved)})")
        p = watch(tv.new_page())

        def wait_js(expr, ms=15000):
            """Polls (wait_for_function would need eval, which the CSP blocks)."""
            for _ in range(ms // 200):
                if p.evaluate(expr):
                    return
                p.wait_for_timeout(200)
            raise AssertionError(f"timed out waiting for: {expr}")

        def k(key, n=1):
            for _ in range(n):
                p.keyboard.press(key)
                p.wait_for_timeout(250)

        def shot(name, page=None):
            (page or p).wait_for_timeout(700)
            (page or p).screenshot(path=str(OUT / f"{name}.png"))

        def section(label):
            p.goto(base + "/tv/" + ("?oldtv=1" if os.environ.get("TV_OLD") else ""))
            p.wait_for_selector(".rail .ri")
            p.wait_for_timeout(800)
            for _ in range(12):
                if p.evaluate("!!document.querySelector('.rail .on')"):
                    break
                k("ArrowLeft")
            k("ArrowUp", 9)
            labels = p.evaluate("[...document.querySelectorAll('.rail .ri')].map((x) => x.textContent)")
            k("ArrowDown", labels.index(label))
            k("Enter")

        # ---------- Off until it's turned on ----------
        section("Photos")
        tabs = lambda: p.evaluate("[...document.querySelectorAll('.head .tabs .btn')].map((x) => x.textContent)")  # noqa: E731
        p.wait_for_selector(".phc")
        check(tabs() == ["Timeline", "Albums"], f"before: only the photo folders ({tabs()})")
        section("Settings")
        check("Off" in p.inner_text(".im-state"), "the TV's Settings say Immich is off and where to turn it on")

        # ---------- Turning it on, on the web ----------
        web = context(1280, 900)
        web.add_cookies([{"name": cookie.split("=")[0], "value": cookie.split("=", 1)[1], "url": base}])
        w = watch(web.new_page())
        w.goto(base + "/#/settings/tvs")
        box = w.locator("#tv-immich")
        expect(box).to_be_visible()
        row = box.locator(".im-tv")
        check(row.count() == 2, "Settings > TVs lists both TVs")
        check(row.filter(has_text="Living Room").locator("input").is_disabled(), "a Shared TV can't be turned on without a PIN")
        row.filter(has_text="Bedroom").locator("input").check()
        expect(box).to_contain_text("On for Bedroom TV")
        box.scroll_into_view_if_needed()
        shot("80-settings-immich-on-tvs", w)
        w.set_viewport_size({"width": 390, "height": 844})
        box.scroll_into_view_if_needed()
        check(w.evaluate("document.documentElement.scrollWidth <= innerWidth"), "fits a phone")
        shot("81-settings-immich-on-tvs-phone", w)

        # ---------- Looking around ----------
        section("Photos")
        p.wait_for_selector(".phc.on")
        check(tabs() == ["Timeline", "Favorites", "Albums", "People", "Folders"], f"after: the Immich tabs, and the folders in their own ({tabs()})")
        check(p.evaluate("document.querySelector('.phc img').src.includes('/api/immich/thumb/')"), "the timeline is Immich's")
        shot("82-tv-immich")
        n = p.evaluate("document.querySelectorAll('.phc').length")
        check(p.evaluate("document.querySelector('.count').textContent") == f"{n} items", f"all {n} are there")
        k("Enter")
        p.wait_for_selector(".pv img")
        wait_js("document.querySelector('.pv-info b').textContent.length > 0")
        check(p.inner_text(".pv-info b") == "Tyler, Texas", "the viewer says where it was taken")
        k("ArrowRight")
        wait_js("document.querySelector('.pv-info b').textContent.startsWith('First')")
        check("2 of" in p.inner_text(".pv-info span") and "Tyler" in p.inner_text(".pv-info span"), "a description goes first, then when, where and which one")
        shot("83-tv-immich-photo")
        # A full picture that takes its time: the small copy is there meanwhile
        held = []
        p.route("**/api/immich/thumb/*size=l*", lambda r: held.append(r))
        k("ArrowRight", 3)
        p.wait_for_selector(".pv img.small")
        wait_js("document.querySelector('.pv img.small').naturalWidth > 0")
        check(p.evaluate("document.querySelector('.pv img.small').clientHeight") >= 500, "the small copy fills the screen while the full one loads")
        shot("83b-tv-immich-small-copy")
        for r in held:
            r.continue_()
        held.clear()
        p.unroute("**/api/immich/thumb/*size=l*")
        wait_js("document.querySelector('.pv img') && document.querySelector('.pv img').src.includes('size=l')")
        check(p.evaluate("!document.querySelector('.pv img.small')"), "then the full one takes its place")
        k("ArrowLeft", 3)
        k("ArrowRight")
        p.wait_for_selector(".pv video")
        wait_js("document.querySelector('.pv video').currentTime > 0.2")
        check(True, "a video plays")
        k("Escape")
        check(p.evaluate("[...document.querySelectorAll('.on')].some((e) => e.classList.contains('phc') && e.offsetParent)"), "Back goes to the photo in the grid")

        def tab(label):
            for _ in range(20):
                if p.evaluate("!!document.querySelector('.head .tabs .on')"):
                    break
                k("ArrowUp")
            i, now = tabs().index(label), p.evaluate("[...document.querySelectorAll('.head .tabs .btn')].findIndex((x) => x.classList.contains('on'))")
            k("ArrowRight" if i > now else "ArrowLeft", abs(i - now))
            k("Enter")
            p.wait_for_timeout(700)

        tab("Favorites")
        check(0 < p.evaluate("document.querySelectorAll('.phbody .phc').length") < n, "Favorites has only some of them")
        tab("Albums")
        names = p.evaluate("[...document.querySelectorAll('.phbody .card')].map((x) => x.textContent)")
        check(any("Lake weekend" in x for x in names), f"Albums ({names})")
        shot("84-tv-immich-albums")
        k("ArrowDown")
        k("Enter")
        p.wait_for_selector(".phalbum .phc")
        check(p.evaluate("[...document.querySelectorAll('.phalbum .btn.on')].map((x) => x.textContent).join()") == "Slideshow", "an album opens on Slideshow")
        shot("85-tv-immich-album")
        k("Enter")
        p.wait_for_selector(".pv")
        check(p.evaluate("!!document.querySelector('.screen.playing')"), "and it starts one")
        k("Escape", 2)
        tab("People")
        check(p.evaluate("[...document.querySelectorAll('.phpeople .card')].map((x) => x.textContent.trim()).join()") .endswith("Emma"), "People shows the ones with a name")
        shot("86-tv-immich-people")
        tab("Folders")
        k("ArrowDown")
        while "Everything" not in p.evaluate("document.querySelector('.phbody .on').textContent"):
            k("ArrowLeft")
        k("Enter")
        p.wait_for_selector(".phalbum .phc")
        check(p.evaluate("document.querySelector('.phalbum .phc img').src.includes('/api/photos/thumb/')"), "Folders > Everything is the photo folders")
        k("Escape")

        # ---------- Turned off again while the TV is on ----------
        w.locator(".im-tv").filter(has_text="Bedroom").locator("input").uncheck()
        expect(w.locator("#tv-immich")).to_contain_text("Off for Bedroom TV")
        quiet = len(errs)
        tab("Timeline")
        check("off on this TV" in p.inner_text(".phbody .empty"), "turning it off stops it at once")
        del errs[quiet:]  # the browser logs the refusal itself
        check(not errs, f"no errors on the pages ({errs[:5]})")
        b.close()
finally:
    proc.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
