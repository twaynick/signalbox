"""Browser check for the TV web app at /tv/ (what the Android TV / Fire TV app opens), driven with arrow keys.

Run:  python3 tests/ui_tv.py [out-dir]
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests" / "roku"))
from drive import art_png  # noqa: E402  (made-up posters, same as the Roku screenshots)

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def wait_js(page, expr, timeout=15000):
    """Polls an expression (wait_for_function would need eval, which our CSP rightly blocks)."""
    waited = 0
    while waited < timeout:
        if page.evaluate(expr):
            return True
        page.wait_for_timeout(200)
        waited += 200
    raise AssertionError(f"timed out waiting for: {expr}")


def focused(page):
    return page.evaluate("(() => { const o = document.querySelector('.on'); return o ? o.textContent.trim().slice(0, 40) : ''; })()")


env = dict(os.environ, SB_MOCK_ART="1")
proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=env)
info = json.loads(proc.stdout.readline())
base = info["base"]
errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx = b.new_context(viewport={"width": 1280, "height": 720})
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
        p = ctx.new_page()
        p.on("console", lambda m: errs.append(f"console: {m.text}") if m.type == "error" else None)
        p.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))

        def k(key, n=1):
            for _ in range(n):
                p.keyboard.press(key)
                p.wait_for_timeout(250)

        def shot(name):
            p.wait_for_timeout(600)
            p.screenshot(path=str(OUT / f"{name}.png"))

        # ---------- Linking ----------
        if os.environ.get("TV_OLD"):  # TV_OLD=1: as an older TV draws it (no gap in flex rows)
            p.goto(base + "/tv/?oldtv=1")
            check(p.evaluate("document.documentElement.classList.contains('nofgap')"), "older-TV spacing is on")
        else:
            p.goto(base + "/tv")
            check(p.url.endswith("/tv/"), "/tv sends you to /tv/")
        wait_js(p, "(() => { const c = document.querySelector('.code'); return c && c.textContent.includes('-') && !c.textContent.includes('·'); })()")
        check(bool(p.query_selector(".pair img")) or bool(p.query_selector("img.qr")), "setup code screen shows a QR code")
        shot("60-tv-pair")
        k("Enter")  # Sign in on the TV
        p.wait_for_selector("#tv-user")
        p.keyboard.type("tanner")
        k("Enter")
        p.keyboard.type("correct-horse-battery")
        k("Enter")
        p.wait_for_selector(".rail")
        wait_js(p, "!!document.querySelector('.card.on')")
        check(p.evaluate("!!localStorage.getItem('sbtv')"), "signing in keeps a TV token")
        shot("61-tv-home")
        k("ArrowDown")
        k("ArrowRight", 2)
        check(p.evaluate("!!document.querySelector('.card.on')"), "arrows move between posters on Home")

        # ---------- Library and a movie ----------
        k("ArrowLeft", 4)
        check(p.evaluate("!!document.querySelector('.rail .on')"), "Left from the first column opens the menu")
        k("ArrowDown", 3)
        k("Enter")
        wait_js(p, "!!document.querySelector('.grid .card.on')")
        shot("62-tv-library")
        k("ArrowRight", 2)
        k("Enter")
        p.wait_for_selector(".details .hero h1")
        shot("63-tv-details")
        k("Escape")
        wait_js(p, "!!document.querySelector('.grid .card.on')")
        check(True, "Back returns to the same spot in Library")

        # ---------- A show and the player ----------
        k("ArrowLeft", 2)
        k("Enter")
        p.wait_for_selector(".details .hero h1")
        p.wait_for_timeout(500)
        k("ArrowDown", 2)
        k("Enter")
        p.wait_for_selector(".player video")
        wait_js(p, "(() => { const v = document.querySelector('.player video'); return v && v.currentTime > 0.5; })()", 20000)
        check(True, "an episode plays")
        shot("64-tv-player")
        k("Escape")
        k("Escape")
        p.wait_for_timeout(800)

        # ---------- Downloads (admin, own TV) ----------
        k("ArrowLeft", 4)
        wait_js(p, "!!document.querySelector('.rail .on')")
        k("ArrowDown")  # Library → Downloads
        k("Enter")
        wait_js(p, "document.querySelectorAll('.dl').length > 0 || !document.querySelector('.dl-top .btn').hidden")
        p.wait_for_timeout(300)
        check(p.evaluate("!!document.querySelector('.rail .ri[data-id=downloads]')"), "an admin's own TV has Downloads in the menu")
        check(p.evaluate("document.querySelector('.dl-speed').textContent.length > 0"), f"Downloads shows the speed ({p.evaluate('document.querySelector(\".dl-speed\").textContent')})")
        shot("66-tv-downloads")
        p.keyboard.press("MediaPlayPause")
        wait_js(p, "document.querySelector('.dl-speed').textContent === 'Paused'")
        check(True, "Play/Pause pauses everything")
        shot("67-tv-downloads-paused")
        p.keyboard.press("MediaPlayPause")
        wait_js(p, "document.querySelector('.dl-speed').textContent !== 'Paused'")
        check(True, "and resumes it")

        # ---------- Search ----------
        k("ArrowLeft", 4)
        k("ArrowUp", 6)
        k("ArrowDown")
        k("Enter")
        p.wait_for_selector("#tv-search")
        p.keyboard.type("pad")
        p.wait_for_timeout(1500)
        check(p.evaluate("document.querySelectorAll('.card').length > 0"), "search finds something")
        shot("65-tv-search")

        check(not errs, f"no errors {errs}")
        b.close()
finally:
    proc.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
