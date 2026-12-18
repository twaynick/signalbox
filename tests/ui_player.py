"""Browser check for stage 2: library, video player, books and the audiobook player.

Run:  python3 tests/ui_player.py [out-dir]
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



# Seerr hands out TMDB poster addresses (on the admin's dashboard); answer them locally
def _png(w, h, rgb):
    import struct, zlib
    row = b"\x00" + bytes(rgb) * w
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(row * h)) + chunk(b"IEND", b"")


GREY_PNG = _png(20, 30, (52, 60, 74))


def tmdb_stub(ctx):
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/png", body=GREY_PNG))
    return ctx


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def watch(page, label):
    errs = []
    page.on("console", lambda m: errs.append(f"{label}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(f"{label} pageerror: {e}"))
    return errs


def wait_js(page, expr, timeout=15000):
    """Polls an expression (wait_for_function would need eval, which our CSP rightly blocks)."""
    waited = 0
    while waited < timeout:
        if page.evaluate(expr):
            return True
        page.wait_for_timeout(200)
        waited += 200
    raise AssertionError(f"timed out waiting for: {expr}")


def sign_in(page, base, user, pw):
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_role("link", name="Library", exact=True)).to_be_visible()


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
info = json.loads(proc.stdout.readline())
base = info["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        # ---------- Mom on a laptop ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 860}))
        page = ctx.new_page()
        errs = watch(page, "mom")
        sign_in(page, base, "mom", "mom-password-1")
        expect(page.locator("#books .li").first).to_be_visible()
        cw = page.locator("section").filter(has=page.get_by_role("heading", name="Continue watching"))
        expect(cw.locator(".pcard")).to_have_count(2)
        expect(cw).to_contain_text("Up next")
        page.wait_for_timeout(600)
        page.screenshot(path=str(OUT / "20-dashboard-continue.png"), full_page=True)

        page.get_by_role("link", name="Library", exact=True).click()
        expect(page.locator(".pgrid .pcard")).to_have_count(5)  # All: movies and shows together
        expect(page.locator("#lib-count")).to_have_text("3 movies · 2 shows")
        page.get_by_role("button", name="Movies").click()
        expect(page.locator(".pgrid .pcard")).to_have_count(3)
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT / "21-library.png"), full_page=True)

        # Converting is a quiet chip that explains itself when tapped, not a big box
        page.goto(base + "/#/movie/5")
        tip = page.get_by_role("button", name="Converts while playing")
        expect(tip).to_be_visible()
        expect(page.locator(".tipbox")).to_be_hidden()
        tip.click()
        expect(tip).to_have_attribute("aria-expanded", "true")
        expect(page.locator(".tipbox")).to_contain_text("converts this one")
        page.goto(base + "/#/movie/6")
        page.get_by_role("button", name="Converts while playing").click()
        expect(page.locator(".tipbox")).to_contain_text("Dolby Digital Plus")
        page.goto(base + "/#/movie/2")
        expect(page.get_by_role("link", name="▶ Resume at 41:40")).to_be_visible()
        expect(page.get_by_role("heading", name="Paddington in Peru")).to_be_visible()
        expect(page.locator(".drow .person")).to_have_count(7)  # the cast row
        expect(page.get_by_role("button", name="More actions")).to_have_count(0)  # members get no admin menu
        page.screenshot(path=str(OUT / "22-movie.png"), full_page=True)

        # Play from the start (the test clip is 20 seconds)
        page.get_by_role("link", name="Start over").click()
        video = page.locator("video")
        expect(video).to_be_visible()
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 1.5", 15000)
        check(True, "the movie plays")
        # Hovering the seek bar shows a preview picture and the time there
        box = page.locator(".vbar input.range").first.bounding_box()
        page.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] / 2)
        expect(page.locator(".vprev")).to_be_visible()
        expect(page.locator(".vprev span")).to_have_text("0:10")
        wait_js(page, "document.querySelector('.vprev img').complete && document.querySelector('.vprev img').naturalWidth > 0", 10000)
        check(True, "seek bar shows a preview picture")
        # Subtitles from the .srt next to the file, drawn over the picture
        page.evaluate("document.querySelector('video').pause()")
        expect(page.get_by_label("Subtitles")).to_be_visible()
        page.get_by_label("Subtitles").select_option(label="English")
        page.evaluate("document.querySelector('video').currentTime = 1.8")
        expect(page.locator(".vcap")).to_have_text("A bear from Peru")
        check(page.locator(".vcap .cue-b").inner_text() == "Peru", "bold text in a cue stays bold")
        page.evaluate("document.querySelector('video').currentTime = 6")
        expect(page.locator(".vcap")).to_have_text("")
        page.evaluate("document.querySelector('video').currentTime = 1.8")
        expect(page.locator(".vcap")).to_have_text("A bear from Peru")
        check(True, "subtitles show at the right moments")
        page.screenshot(path=str(OUT / "23-player.png"))
        page.mouse.move(400, 400)
        page.keyboard.press("ArrowRight")
        t = page.evaluate("document.querySelector('video').currentTime")
        check(t > 9, f"arrow key skips ahead ({t:.1f}s)")
        page.evaluate("document.querySelector('video').pause()")
        page.wait_for_timeout(500)
        page.get_by_role("link", name="Back").click()
        expect(page.get_by_role("heading", name="Paddington in Peru")).to_be_visible()
        expect(page.get_by_text("% watched ·")).to_be_visible()  # saved where she stopped (the test clip is short)

        # A show: the next episode after the one she finished, then "Up next"
        page.goto(base + "/#/show/10")
        expect(page.get_by_role("link", name="▶ Play S4 · E2")).to_be_visible()
        page.screenshot(path=str(OUT / "24-show.png"), full_page=True)
        # Show → season → episodes
        page.locator(".drow .pcard").filter(has_text="Season 4").click()
        expect(page.get_by_role("heading", name="Season 4")).to_be_visible()
        rows = page.locator(".elist .erow")
        expect(rows).to_have_count(3)
        expect(rows.nth(0)).to_contain_text("Watched")
        expect(rows.nth(1)).to_contain_text("Up next")
        expect(rows.nth(1)).to_have_attribute("href", "#/watch/episode/302")
        page.screenshot(path=str(OUT / "24b-season.png"), full_page=True)
        page.get_by_role("link", name="← The Bear").click()
        page.get_by_role("link", name="▶ Play S4 · E2").click()
        wait_js(page, "document.querySelector('video') && document.querySelector('video').readyState >= 1", 15000)
        page.evaluate("const v=document.querySelector('video'); v.currentTime = v.duration - 3")
        expect(page.locator(".upnext")).to_contain_text("S4 · E3")
        page.screenshot(path=str(OUT / "25-up-next.png"))
        page.get_by_role("link", name="Back").click()

        # Converting: Dolby Digital Plus audio (Chrome can't), then an old XviD .avi
        page.goto(base + "/#/movie/6")
        expect(page.locator(".chip.tip")).to_contain_text("Converts while playing")
        page.get_by_role("link", name="▶ Play").click()
        expect(page.locator(".watch .chip")).to_have_text("Converting audio")
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 1.5", 20000)
        check(True, "Dolby Digital Plus file plays with converted audio")
        page.get_by_label("Audio track").select_option(label="Español · AAC · Mono")
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 0.8", 20000)
        check(True, "switching audio track keeps playing")
        # Skip far ahead: the conversion restarts at the new spot and the clock shows the real time
        page.evaluate("const r=document.querySelector('.vbar input.range'); r.value='750'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change'))")
        wait_js(page, "(() => { const t = document.querySelector('.vtime').textContent; return /^0:1[5-9]/.test(t); })()", 20000)
        check(True, "seeking in a converted stream lands at the right time")
        # Subtitles inside the file stay in step on a converted stream that starts partway in
        page.get_by_label("Subtitles").select_option(label="English · SDH")
        page.evaluate("const r=document.querySelector('.vbar input.range'); r.value='275'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change'))")
        expect(page.locator(".vcap")).to_have_text("Second line", timeout=20000)
        check(True, "subtitles line up on a converted stream after seeking")
        page.mouse.move(500, 300)
        page.screenshot(path=str(OUT / "32-converting-audio.png"))
        page.goto(base + "/#/watch/movie/5")
        expect(page.locator(".watch .chip")).to_contain_text("Converting · ")
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 1.5", 30000)
        check(True, "old XviD file plays fully converted")
        page.mouse.move(500, 300)
        page.screenshot(path=str(OUT / "33-converting-video.png"))
        page.goto(base + "/#/library")

        # Books
        page.get_by_role("link", name="Books").first.click()
        expect(page.locator(".pgrid .pcard")).to_have_count(3)
        page.screenshot(path=str(OUT / "26-books.png"), full_page=True)
        page.locator(".pgrid .pcard").filter(has_text="Project Hail Mary").click()
        expect(page.get_by_role("heading", name="Chapters")).to_be_visible()
        page.get_by_role("button", name="▶ Play").click()
        expect(page.locator("#player .mini")).to_be_visible()
        wait_js(page, "document.querySelector('#player .vtime') && document.querySelector('#player .vtime').textContent !== '0:00'", 15000)
        page.locator(".chap").nth(2).click()  # chapter 3 is in the second file
        page.wait_for_timeout(1500)
        expect(page.locator("#player .ch")).to_have_text("Chapter 3")
        page.screenshot(path=str(OUT / "27-book-playing.png"), full_page=True)
        # Keeps playing while she moves around
        page.get_by_role("link", name="My list").click()
        expect(page.get_by_role("heading", name="My list")).to_be_visible()
        before = page.locator("#player .vtime").first.inner_text()
        page.wait_for_timeout(2200)
        after = page.locator("#player .vtime").first.inner_text()
        check(before != after, f"book keeps playing across pages ({before} → {after})")
        page.screenshot(path=str(OUT / "28-mini-player.png"))
        check(not errs, f"mom: no errors {errs}")
        ctx.close()

        # ---------- Phone ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True))
        page = ctx.new_page()
        errs = watch(page, "phone")
        sign_in(page, base, "mom", "mom-password-1")
        page.goto(base + "/#/library")
        expect(page.locator(".pgrid .pcard").first).to_be_visible()
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "29-phone-library.png"), full_page=True)
        w = page.evaluate("document.scrollingElement.scrollWidth")
        check(w <= 391, f"phone library: no sideways scroll ({w})")
        page.goto(base + "/#/book/li_2")
        page.get_by_role("button", name="▶ Resume at 0:20").click()
        expect(page.locator("#player .mini")).to_be_visible()
        page.wait_for_timeout(800)
        page.screenshot(path=str(OUT / "30-phone-book.png"), full_page=False)
        w = page.evaluate("document.scrollingElement.scrollWidth")
        check(w <= 391, f"phone book: no sideways scroll ({w})")
        # Quality can be lowered on a phone (for watching away from home), and it's remembered
        # (the test clips are tiny, so pretend this one is 1080p to get choices)
        def as_1080(route):
            r = route.fetch()
            d = r.json()
            d["video"]["height"] = 1080
            route.fulfill(response=r, json=d)
        page.route("**/api/play/movie/6?*", as_1080)
        page.goto(base + "/#/watch/movie/6")
        q = page.get_by_label("Quality")
        expect(q).to_be_visible()
        q.select_option(label="480p · 2 Mbps")
        page.wait_for_timeout(500)
        page.goto(base + "/#/library")
        page.goto(base + "/#/watch/movie/6")
        expect(page.get_by_label("Quality")).to_have_value("480")
        page.screenshot(path=str(OUT / "30-phone-player.png"))
        w = page.evaluate("document.scrollingElement.scrollWidth")
        check(w <= 391, f"phone player: no sideways scroll ({w})")
        page.evaluate("localStorage.removeItem('sb.quality')")
        page.unroute("**/api/play/movie/6?*")
        for path, name in (("/#/movie/2", "movie"), ("/#/show/10", "show"), ("/#/show/10/season/4", "season")):
            page.goto(base + path)
            expect(page.locator(".dhero h1")).to_be_visible()
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / f"30-phone-{name}.png"), full_page=True)
            w = page.evaluate("document.scrollingElement.scrollWidth")
            check(w <= 391, f"phone {name} page: no sideways scroll ({w})")
        check(not errs, f"phone: no errors {errs}")
        ctx.close()

        # ---------- Admin: Settings → Video playback ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "admin")
        sign_in(page, base, "tanner", "correct-horse-battery")
        # The admin's ⋯ menu talks to Radarr
        page.goto(base + "/#/movie/2")
        expect(page.get_by_role("region", name="More like this").locator(".pcard").filter(has_text="Back to the Future")).to_have_attribute("href", "#/movie/5")
        page.get_by_role("button", name="More actions").click()
        expect(page.get_by_role("menuitem", name="Open in Radarr ↗")).to_have_attribute("href", re.compile(r"/movie/516729$"))
        page.get_by_role("menuitem", name="Search automatically").click()
        expect(page.locator(".toast").filter(has_text="Radarr is searching for it")).to_be_visible()
        expect(page.get_by_role("menu")).to_be_hidden()
        page.goto(base + "/#/show/10/season/4")
        page.get_by_role("button", name="More actions").click()
        page.keyboard.press("Escape")
        expect(page.get_by_role("menu")).to_be_hidden()
        # Find releases: search the indexers by hand, season packs first, grab one
        page.get_by_role("button", name="More actions").click()
        page.get_by_role("menuitem", name="Find releases…").click()
        dlg = page.locator("dialog.rel")
        expect(dlg).to_be_visible()
        expect(dlg.locator(".rel-status")).to_contain_text("Asking your indexers")
        expect(dlg.locator(".rel-row").first).to_be_visible(timeout=15000)
        expect(dlg.locator(".rel-status")).to_contain_text("5 releases · 3 season packs")
        expect(dlg.get_by_role("button", name="Season packs · 3")).to_have_attribute("aria-pressed", "true")
        expect(dlg.locator(".rel-row")).to_have_count(3)
        expect(dlg.locator(".rel-row").first).to_contain_text("Smallest pack")
        expect(dlg.locator(".rel-row.bad .rel-why")).to_contain_text("480p is not wanted")
        expect(dlg.locator(".rel-foot")).to_contain_text("Every episode one by one")
        page.screenshot(path=str(OUT / "35-find-releases.png"))
        dlg.get_by_label("Quality").select_option("2160")
        expect(dlg.locator(".rel-row")).to_have_count(1)
        dlg.get_by_label("Quality").select_option("all")
        dlg.get_by_label("Hide rejected").check()
        expect(dlg.locator(".rel-row")).to_have_count(2)
        dlg.get_by_role("button", name="Episodes · 2").click()
        expect(dlg.locator(".rel-row")).to_have_count(2)
        # One episode: its own search
        dlg.get_by_role("button", name="Episode 5, Replicants, missing").click()
        expect(dlg.locator(".rel-status")).to_contain_text("1 release")
        expect(dlg.locator(".rel-row")).to_have_count(1)
        page.screenshot(path=str(OUT / "35b-find-one-episode.png"))
        first = dlg.locator(".rel-row").first
        first.get_by_role("button", name="Grab").click()
        first.get_by_role("button", name="Yes, grab it").click()
        expect(first.locator(".ok-line")).to_contain_text("Grabbed")
        expect(page.locator(".toast").filter(has_text="Sonarr sent it")).to_be_visible()
        dlg.get_by_role("button", name="Whole season").click()
        expect(dlg.locator(".rel-status")).to_contain_text("5 releases")
        dlg.get_by_role("button", name="Close").click()
        expect(dlg).to_have_count(0)
        # Movies too
        page.goto(base + "/#/movie/6")
        page.get_by_role("button", name="More actions").click()
        page.get_by_role("menuitem", name="Find releases…").click()
        expect(page.locator("dialog.rel .rel-row")).to_have_count(4, timeout=15000)
        page.keyboard.press("Escape")
        expect(page.locator("dialog.rel")).to_have_count(0)
        page.goto(base + "/#/settings/playback")
        page.get_by_role("button", name="Test this method").click()
        expect(page.locator(".msg.ok").filter(has_text="Converted 4 seconds")).to_be_visible(timeout=60000)
        page.get_by_role("button", name="Save and check").click()
        expect(page.locator(".msg.ok").filter(has_text="Radarr: Found")).to_be_visible()
        expect(page.locator(".msg.ok").filter(has_text="Sonarr: Found")).to_be_visible()
        page.screenshot(path=str(OUT / "31-settings-playback.png"), full_page=True)
        # Link a TV: the TV asks for a code, the admin types it in
        import urllib.request
        req = urllib.request.Request(base + "/api/tv/pair/start", data=b'{"deviceName":"Living Room TV","model":"Roku TV"}', headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        pair = json.loads(urllib.request.urlopen(req).read())
        # Scanning the TV's QR code opens /link?code=… : the TV's name, one Link button
        page.goto(base + "/link?code=" + pair["code"])
        expect(page.locator(".link-tv")).to_contain_text("Living Room TV")
        expect(page.locator(".link-tv")).to_contain_text("(Roku TV)")
        page.get_by_label("Shared TV").check()
        page.get_by_role("button", name="Link", exact=True).click()
        expect(page.get_by_role("heading", name="Linked")).to_be_visible()
        page.goto(base + "/#/tvs")
        expect(page.locator(".li").filter(has_text="Living Room TV")).to_contain_text("Shared")
        # Typing the code in Settings → TVs still works
        req = urllib.request.Request(base + "/api/tv/pair/start", data=b'{"deviceName":"Den TV","model":"Roku Express"}', headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        pair2 = json.loads(urllib.request.urlopen(req).read())
        page.fill("#tv-code", pair2["code"].lower())
        page.get_by_role("button", name="Link TV").click()
        expect(page.locator(".msg.ok")).to_contain_text("Linked")
        expect(page.locator(".li").filter(has_text="Den TV")).to_contain_text("Personal")
        page.screenshot(path=str(OUT / "34-settings-tvs.png"), full_page=True)
        check(not errs, f"admin: no errors {errs}")
        ctx.close()
        b.close()
finally:
    proc.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
