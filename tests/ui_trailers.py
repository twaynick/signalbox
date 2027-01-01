"""Browser check for trailers: choosing one on a title's page, and the checks in Settings.

Run:  python3 tests/ui_trailers.py [out-dir]
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []
RESULTS = [
    {"id": "wrongMovie1", "title": "The Bear (1988) Official Trailer", "channel": "Classic Trailers", "channel_is_verified": True, "duration": 131},
    {"id": "networkOwn1", "title": "The Bear | Official Trailer | FX", "channel": "FX Networks", "channel_is_verified": True, "duration": 148},
]


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def sign_in(b, base, w, h):
    ctx = b.new_context(viewport={"width": w, "height": h})
    ctx.route("https://**", lambda r: r.abort())
    page = ctx.new_page()
    page.on("pageerror", lambda e: check(False, f"no page errors ({e})"))
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    expect(page.locator("header .me")).to_be_visible()
    return page


def go(page, where):
    page.evaluate("(h) => { location.hash = h }", where)


def fits(page):
    return page.evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open]')].every((d) => d.scrollWidth <= d.clientWidth + 1)")


def main():
    found = Path(tempfile.mkdtemp()) / "search.json"
    found.write_text(json.dumps(RESULTS))
    env = {**os.environ, "SB_FAKE_YT_SEARCH": str(found), "SB_MOCK_WRONG_TRAILER": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "tests" / "dev.js")], stdout=subprocess.PIPE, text=True, cwd=ROOT, env=env)
    info = json.loads(srv.stdout.readline())
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            page = sign_in(b, info["base"], 1280, 860)
            go(page, "#/settings/playback")
            card = page.locator("#show-trailers")
            expect(card).to_be_visible()
            sw = card.get_by_role("checkbox")
            expect(sw).to_be_enabled()
            check(not sw.is_checked(), "Trailarr still searches by itself to begin with")
            sw.check()
            expect(card).to_contain_text("Saved in Trailarr")
            check(not page.locator("#movie-trailers").get_by_role("checkbox").is_checked(), "movies have their own switch")
            card.get_by_role("button", name="Check show trailers").click()
            expect(card).to_contain_text("1 show has a trailer that looks wrong", timeout=10000)
            expect(card).to_contain_text("The Bear (1988) Official Trailer")
            card.scroll_into_view_if_needed()
            check(fits(page), "nothing sticks out on a computer")
            card.screenshot(path=str(OUT / "trailers-check.png"))

            phone = sign_in(b, info["base"], 390, 844)
            go(phone, "#/settings/playback")
            pc = phone.locator("#show-trailers")
            expect(pc).to_contain_text("1 show has a trailer that looks wrong", timeout=10000)
            check(fits(phone), "nothing sticks out on a phone")
            pc.screenshot(path=str(OUT / "trailers-check-phone.png"))
            go(phone, "#/show/10")
            phone.get_by_role("button", name="More actions").click()
            phone.get_by_role("menuitem", name="Choose the trailer…").click()
            expect(phone.locator(".tr-sheet .tr-row").first).to_be_visible()
            check(fits(phone), "the sheet fits a phone")
            phone.screenshot(path=str(OUT / "trailers-choose-phone.png"))

            card.get_by_role("button", name="Replace: The Bear").click()
            expect(card.locator(".tr-state")).to_contain_text("Trailarr", timeout=8000)
            check(card.get_by_role("button", name="Replace: The Bear").count() == 0, "a replaced one can't be replaced twice")
            card.screenshot(path=str(OUT / "trailers-downloading.png"))
            expect(card.locator(".tr-state")).to_contain_text("Done", timeout=15000)
            card.get_by_role("button", name="Check again").click()
            expect(card).to_contain_text("No wrong trailers found", timeout=8000)
            check(card.locator(".tr-row").count() == 0, "checking again doesn't bring it back")

            # A video YouTube took away: the list has to say that it didn't work
            go(page, "#/settings/playback")
            films = page.locator("#movie-trailers")
            films.get_by_role("button", name="Check movie trailers").click()
            expect(films).to_contain_text("1 movie has a trailer that looks wrong", timeout=10000)
            expect(films).to_contain_text("Paddington 2")
            films.get_by_text("1 movie to look at yourself").click()
            expect(films).to_contain_text("Wicked Trailer")
            films.screenshot(path=str(OUT / "trailers-movies.png"))
            films.get_by_role("button", name="Choose a trailer: Paddington in Peru").click()
            sheet = page.locator(".tr-sheet")
            expect(sheet.locator(".tr-row").first).to_contain_text("The one Radarr has")
            sheet.get_by_label("YouTube link").fill("https://youtu.be/goneTrailr1")
            sheet.get_by_role("button", name="Use this link").click()
            expect(films.locator(".tr-state")).to_contain_text("didn't download", timeout=20000)
            expect(films.locator(".tr-state")).to_contain_text("Video unavailable")
            expect(films.get_by_role("button", name="Try again: Paddington in Peru")).to_be_visible()
            check(films.locator("details[open]").count() == 1, "an open list stays open")
            films.screenshot(path=str(OUT / "trailers-failed.png"))
            go(phone, "#/settings/playback")
            pf = phone.locator("#movie-trailers")
            expect(pf.locator(".tr-state")).to_contain_text("didn't download", timeout=8000)
            check(fits(phone), "a failed one fits a phone")
            pf.screenshot(path=str(OUT / "trailers-failed-phone.png"))

            go(page, "#/movie/2")
            page.get_by_role("button", name="More actions").click()
            page.get_by_role("menuitem", name="Choose the trailer…").click()
            expect(page.locator(".tr-sheet")).to_contain_text("No trailer for this movie")
            page.locator(".tr-sheet").get_by_role("button", name="Close").click()

            go(page, "#/show/10")
            page.get_by_role("button", name="More actions").click()
            page.get_by_role("menuitem", name="Choose the trailer…").click()
            sheet = page.locator(".tr-sheet")
            expect(sheet.locator(".tr-row")).to_have_count(3)
            expect(sheet.locator(".tr-row").nth(0)).to_contain_text("Listed on TMDB")
            expect(sheet.locator(".tr-row").nth(1)).to_contain_text("FX Networks")
            expect(sheet.locator(".tr-row").nth(2)).to_contain_text("Might not be")
            page.screenshot(path=str(OUT / "trailers-choose.png"))
            sheet.get_by_label("YouTube link").fill("nonsense")
            sheet.get_by_role("button", name="Use this link").click()
            expect(sheet).to_contain_text("doesn't look like a YouTube link")
            sheet.get_by_role("button", name="Use The Bear | Official Trailer | FX").click()
            expect(sheet).to_have_count(0)
            expect(page.locator("#toasts")).to_contain_text("Trailarr is getting the trailer")
            b.close()
    finally:
        srv.terminate()
    print(f"{len(failures)} failures")
    sys.exit(1 if failures else 0)


main()
