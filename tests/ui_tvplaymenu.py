"""Browser check for the settings that open with Down while something plays, on the TV page.

Run:  python3 tests/ui_tvplaymenu.py [out-dir]
"""
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what, flush=True)
    if not cond:
        failures.append(what)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_HD="1"))
base = json.loads(proc.stdout.readline())["base"]
H = {"X-SignalBox": "1"}
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx = b.new_context(viewport={"width": 1280, "height": 720})
        ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
        page = ctx.new_page()
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("link", name="Library", exact=True).first).to_be_visible()
        got = page.request.post(base + "/api/tv/pair/start", data={"deviceName": "Bedroom TV"}, headers=H).json()
        page.request.post(base + "/api/tvs/link", data={"code": got["code"]}, headers=H)
        tok = page.request.post(base + "/api/tv/pair/poll", data={"pairId": got["pairId"], "poll": got["poll"]}, headers=H).json()
        A = {**H, "Authorization": "Bearer " + tok["token"]}
        page.request.post(base + "/api/tv/progress", data={"key": "movie:6", "pos": 31, "dur": 60}, headers=A)

        tv = ctx.new_page()
        errs, plans = [], []
        tv.on("pageerror", lambda e: errs.append(f"{e} {(e.stack or '')[:300]}"))
        tv.on("request", lambda r: plans.append(r.url) if "/api/tv/play/movie/" in r.url else None)
        tv.goto(base + "/tv/")
        # Chromium here can't play Dolby audio, but a TV can: say so, and give it the sound it can play
        tv.evaluate("(t) => { localStorage.setItem('sbtv', JSON.stringify(t)); }", tok)
        tv.add_init_script("const q = MediaSource.isTypeSupported.bind(MediaSource); MediaSource.isTypeSupported = (t) => /ec-3/.test(t) || q(t);")
        tv.reload()
        tv.wait_for_timeout(2500)
        if tv.locator(".welcome, .wface").count():
            tv.keyboard.press("Escape")
            tv.wait_for_timeout(500)

        k = lambda key, n=1: [(tv.keyboard.press(key), tv.wait_for_timeout(150)) for _ in range(n)]
        v = lambda: tv.evaluate("(() => { const v = document.querySelector('.player video'); return v ? { t: v.currentTime, paused: v.paused, src: v.src } : { t: 0, paused: true, src: '' }; })()")
        menu = lambda: tv.evaluate("[...document.querySelectorAll('.picklist .btn')].map((b) => [b.firstChild.textContent, (b.querySelector('.val') || {}).textContent || '', !!b.querySelector('svg')])")
        head = lambda: tv.locator(".dialog:not([aria-hidden]) h2").inner_text() if tv.locator(".dialog:not([aria-hidden]) h2").count() else ""
        shot = lambda n: (tv.wait_for_timeout(250), tv.screenshot(path=str(OUT / f"{n}.png")))

        def until(fn, what, timeout=15):
            end = time.time() + timeout
            while time.time() < end:
                if fn():
                    check(True, what)
                    return
                tv.wait_for_timeout(100)
            check(False, f"{what} {v()} {menu()}")

        def choose(word):
            names = [m[0] for m in menu()]
            at = tv.evaluate("[...document.querySelectorAll('.picklist .btn')].findIndex((b) => b.classList.contains('on'))")
            to = next((i for i, n in enumerate(names) if n.startswith(word)), None)
            if to is None:
                check(False, f"{word} is in {names}")
                return
            k("ArrowDown" if to > at else "ArrowUp", abs(to - at))
            k("Enter")
            tv.wait_for_timeout(250)

        k("Enter")
        tv.wait_for_timeout(1200)
        k("Enter")
        until(lambda: v()["t"] > 31, "the movie plays from where it was")
        check("/api/stream/" in v()["src"], "as it is")
        tv.evaluate("document.querySelector('.player video').currentTime = 5")
        tv.wait_for_timeout(500)
        k("ArrowDown")
        until(lambda: head() == "Settings", "Down opens the settings", 3)
        shot("playmenu-tv")
        m = {x[0]: x[1] for x in menu()}
        check(m.get("Quality") == "Original" and m.get("Audio", "").startswith("English 5.1") and m.get("Subtitles") == "Off" and m.get("Sleep timer") == "Off" and "Subtitle size" not in m, f"with what's set now {m}")
        check(not v()["paused"], "the video goes on under it")
        choose("Quality")
        check([x[0] for x in menu()] == ["Original", "720p · 4 Mbps", "480p · 2 Mbps"] and menu()[0][2], f"the qualities {menu()}")
        shot("playmenu-tv-quality")
        k("Escape")
        until(lambda: head() == "Settings", "Back returns to the settings", 3)
        t = v()["t"]
        choose("Quality")
        choose("480p")
        until(lambda: ("height=480" in v()["src"] or v()["src"].startswith("blob:")) and v()["t"] > t and not v()["paused"], "480p goes on from the same place", 25)
        check(v()["t"] < t + 14, f"not further along {t} {v()}")
        check(tv.evaluate("document.querySelector('.player video').videoHeight") == 480, "and it's really 480p")
        k("ArrowDown")
        until(lambda: head() == "Settings", "the settings again", 3)
        m = {x[0]: x[1] for x in menu()}
        check(m["Quality"].startswith("480p") and "converts it to 480p" in tv.locator(".dialog .kicker").inner_text().lower(), f"say so {m}")
        choose("Audio")
        choose("Español")
        until(lambda: "audio=1" in plans[-1] and "height=480" in plans[-1], "the other audio track is asked for, in the same quality", 5)
        until(lambda: v()["t"] > t and not v()["paused"], "and plays", 25)
        k("ArrowDown")
        choose("Quality")
        choose("Best")
        until(lambda: "height=1080" in v()["src"] or v()["src"].startswith("blob:"), "back to the best", 5)
        tv.wait_for_timeout(1500)
        k("ArrowDown")
        m = {x[0]: x[1] for x in menu()}
        check(m["Quality"] == "Best (1080p)" and m["Audio"].startswith("Español"), f"another audio track keeps being converted {m}")
        choose("Subtitles")
        choose("English")
        until(lambda: head() == "", "picking one closes the settings", 3)
        k("ArrowDown")
        choose("Subtitle size")
        choose("Large")
        k("ArrowDown")
        choose("Subtitle timing")
        shot("playmenu-tv-timing")
        choose("2 seconds later")
        # The cue at 0:05 to 0:08.5 in the file
        tv.evaluate("document.querySelector('.player video').currentTime = 0")
        tv.evaluate("document.querySelector('.player video').pause()")
        def cue(at):
            tv.evaluate("(t) => { document.querySelector('.player video').currentTime = t; }", at)
            tv.wait_for_function("(t) => { const v = document.querySelector('.player video'); return !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - t) < 0.2; }", arg=at, timeout=20000)
            tv.wait_for_timeout(500)
            return tv.evaluate("(() => { const c = document.querySelector('.cap'); return [c.hidden ? '' : c.textContent, c.firstChild.style.fontSize]; })()")
        a, late = cue(6.5), cue(9.5)
        check(a[0] == "" and late[0] == "Second line", f"2 seconds later {a} {late}")
        check(late[1] == "59px", f"and larger {late}")
        shot("playmenu-tv-large")
        k("Escape")
        tv.wait_for_timeout(500)
        tv.evaluate("localStorage.setItem('sbtv.quality', '720')")
        n = len(plans)
        k("Enter")
        until(lambda: len(plans) > n and "height=720" in plans[-1] and "alang" not in plans[-1] and "audio=" not in plans[-1], f"the quality is kept, the audio track isn't {plans[-1:]}", 5)
        k("Escape", 2)
        check(not errs, f"no errors {errs[:3]}")
        b.close()
finally:
    proc.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
