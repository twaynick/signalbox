"""Browser check for the year in review: a full year, one evening, nothing at all, and an older year.

Run:  python3 tests/ui_year.py [out-dir]
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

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


env = dict(os.environ, SB_MOCK_ART="1", SB_MOCK_YEAR="1")
proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=env)
base = json.loads(proc.stdout.readline())["base"]
errs = []
SMALL = {"year": 2026, "years": [2026], "final": False, "note": "SignalBox started counting on December 24, so anything you watched before that isn't here.", "sec": 2220, "hours": 0.6, "plays": 2,
         "movies": 0, "episodes": 1, "shows": 1, "topShows": [{"kind": "show", "title": "The Bear", "year": None, "count": 1, "sec": 2220, "hours": 0.6, "poster": None, "id": 10}],
         "topMovies": [], "months": [], "day": None, "streak": 0, "screen": None,
         "pending": False, "added": {"movies": 0, "shows": 0}, "sources": ["SignalBox"], "about": "This is what you watched in SignalBox."}
NONE = {**SMALL, "sec": 0, "hours": 0, "plays": 0, "episodes": 0, "shows": 0, "topShows": []}


def art(ctx):
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))


def answer(data):
    return lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(data))


def sign_in(ctx, user, pw):
    p = ctx.new_page()
    p.set_default_timeout(10000)
    p.on("pageerror", lambda e: errs.append(str(e)))
    p.goto(base)
    p.fill("input[autocomplete=username]", user)
    p.fill("input[type=password]", pw)
    p.click("button[type=submit]")
    p.wait_for_selector("main.dash")
    return p


try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, size in [("desktop", (1440, 1000)), ("phone", (390, 844))]:
            ctx = b.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=name == "phone", is_mobile=name == "phone", device_scale_factor=2 if name == "phone" else 1)
            art(ctx)
            p = sign_in(ctx, "tanner", "correct-horse-battery")
            p.goto(base + "/#/account")
            p.click("#my-year a")
            p.wait_for_selector(".yr-big")
            p.wait_for_timeout(800)
            check(p.locator(".yr-row").count() >= 3, f"{name}: top shows and movies")
            check("added to the library" in p.inner_text("#main").lower(), f"{name}: what they added")
            check("SignalBox, Plex and Jellyfin" in p.inner_text(".yr-foot"), f"{name}: says where it comes from")
            check(p.locator(".yr-bars .wb").count() >= 2, f"{name}: month by month")
            check(p.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{name}: nothing runs off the side")
            p.screenshot(path=str(OUT / f"year-{name}.png"), full_page=True)
            p.locator("a.yr-row").first.click()
            p.wait_for_selector(".dhero")
            check("#/show/" in p.url, f"{name}: a title opens its page")
            # What it says when there's little or nothing
            for what, data in [("one-evening", SMALL), ("nothing", NONE), ("older", {**SMALL, "years": [2027, 2026], "final": True})]:
                p.route("**/api/me/year*", answer(data))
                p.goto(base + f"/#/year?year=2026&t={what}")
                p.wait_for_selector("#main .yr-foot")
                text = p.inner_text("#main")
                check("December 24" in text, f"{name}, {what}: says when counting started")
                check("Month by month" not in text and "Biggest day" not in text, f"{name}, {what}: nothing made up from little")
                p.screenshot(path=str(OUT / f"year-{name}-{what}.png"), full_page=True)
                if what == "nothing":
                    check("Nothing here yet" in text and p.locator(".yr-big").count() == 0, f"{name}: empty page")
                if what == "older":
                    check("so far" not in text and p.locator(".yr-years a").count() == 2, f"{name}: finished year, with a button for each year")
                p.unroute("**/api/me/year*")
            # Plex takes its time: SignalBox's part first, the rest without a reload
            turns = []
            p.route("**/api/me/year*", lambda r: (turns.append(1), answer({**SMALL, "pending": True} if len(turns) < 3 else {**SMALL, "plays": 9, "sec": 36000, "hours": 10})(r))[1])
            p.goto(base + "/#/year?year=2026&t=slow")
            p.locator(".yr-big b", has_text="10").wait_for()
            check(len(turns) == 3 and p.locator(".yr-wait").count() == 0, f"{name}: fills in when Plex and Jellyfin are done")
            p.unroute("**/api/me/year*")
            # The dashboard line, whatever the season is
            p.route("**/api/me/year/banner", lambda r: r.fulfill(status=200, content_type="application/json", body='{"show":true,"year":2026,"hours":143}'))
            p.clock.install(time="2026-12-24T12:00:00")
            p.goto(base + "/#/")
            p.reload()
            p.wait_for_selector("#year-banner")
            p.wait_for_timeout(500)
            p.screenshot(path=str(OUT / f"year-{name}-banner.png"))
            if name == "phone":
                p.click("#year-banner button")
                check(p.locator("#year-banner").count() == 0, "Hide takes it away")
            ctx.close()
        # On a TV
        ctx = b.new_context(viewport={"width": 1920, "height": 1080})
        art(ctx)
        req = ctx.request
        head = {"X-SignalBox": "1"}
        start = req.post(base + "/api/tv/pair/start", data={"deviceName": "Bedroom TV"}, headers=head).json()
        req.post(base + "/api/login", data={"username": "tanner", "password": "correct-horse-battery"}, headers=head)
        req.post(base + "/api/tvs/link", data={"code": start["code"]}, headers=head)
        got = req.post(base + "/api/tv/pair/poll", data={"pairId": start["pairId"], "poll": start["poll"]}, headers=head).json()
        p = ctx.new_page()
        p.on("pageerror", lambda e: errs.append(str(e)))
        p.add_init_script(f"localStorage.setItem('sbtv', JSON.stringify({json.dumps({'token': got['token'], 'mediaKey': got['mediaKey']})}))")
        p.goto(base + "/tv/")
        p.wait_for_timeout(4000)
        if p.locator(".rail").count() == 0:
            p.keyboard.press("Escape")  # the first-run questions
            p.wait_for_timeout(1500)
        for data, name in [(None, "full"), (NONE, "nothing")]:
            if data:
                p.route("**/api/tv/year*", answer(data))
            p.evaluate("[...document.querySelectorAll('.rail .ri')].pop().click()")
            p.wait_for_selector(".yearbtn")
            p.evaluate("document.querySelector('.yearbtn').click()")
            p.wait_for_selector(".yr")
            p.wait_for_timeout(1000)
            p.screenshot(path=str(OUT / f"year-tv-{name}.png"))
            if not data:
                check("Added to the library" in p.inner_text(".yr"), "TV: what they added")
                check(p.locator(".year-page .card.on").count() == 1, "TV: the first poster has the focus")
                p.keyboard.press("ArrowDown")
                p.wait_for_timeout(600)
                p.screenshot(path=str(OUT / "year-tv-movies.png"))
            else:
                check(p.locator(".year-page .btn.on").count() == 1, "TV: an empty year has a Back button")
            p.keyboard.press("Escape")
            p.wait_for_timeout(500)
            check(p.locator(".year-page").count() == 0, "TV: Back returns to Settings")
        b.close()
    check(not errs, f"no page errors {errs[:3]}")
finally:
    proc.terminate()
print(f"{len(failures)} failures")
sys.exit(1 if failures else 0)
