"""Browser check: star ratings on movie and show pages, and Picked for you, on the web and in the TV web app.

Run:  python3 tests/ui_ratings.py [out-dir]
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
from drive import art_png  # noqa: E402  (made-up posters)

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_ART="1"))
base = json.loads(proc.stdout.readline())["base"]


def call(path, body=None, cookie=None):
    h = {"Content-Type": "application/json", "X-SignalBox": "1", **({"Cookie": cookie} if cookie else {})}
    r = urllib.request.urlopen(urllib.request.Request(base + path, data=json.dumps(body).encode() if body is not None else None, headers=h))
    return json.loads(r.read()), r.headers.get("Set-Cookie")


def art(ctx):
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))


errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        # ---------- Web ----------
        for name, args in [("computer", {"viewport": {"width": 1440, "height": 900}}), ("phone", {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True})]:
            ctx = b.new_context(**args)
            art(ctx)
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            page = ctx.new_page()
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            page.wait_for_selector(".top .me")
            stars = page.get_by_role("group", name="Your rating")
            lit = lambda: stars.locator(".star.on").count()
            if name == "computer":
                page.goto(base + "/#/library")
                page.wait_for_selector(".pgrid a")
                page.wait_for_timeout(500)
                check(not page.get_by_role("heading", name="Picked for you").is_visible(), "no Picked for you before anything is rated")
            page.goto(base + "/#/movie/5")
            stars.wait_for()
            check(lit() == 0 and "Rate it" in stars.inner_text(), f"{name}: a movie that isn't rated has empty stars")
            stars.get_by_role("button", name="4 stars").click()
            page.get_by_text("Your first rating").wait_for()
            page.reload()
            stars.wait_for()
            check(lit() == 4, f"{name}: four stars, still there after a reload")
            check(stars.get_by_role("button", name="4 stars").get_attribute("aria-pressed") == "true", f"{name}: screen readers hear which one it is")
            box = stars.locator(".star").first.bounding_box()
            check(box["height"] >= 44, f"{name}: big enough to tap ({box['height']:.0f} px)")
            page.mouse.move(2, 2)
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / f"stars-{name}.png"))
            page.goto(base + "/#/library")
            picks = page.get_by_role("region", name="Picked for you")
            picks.wait_for()
            titles = picks.locator(".pcard .t").all_inner_texts()
            check("Paddington in Peru" in titles and "Back to the Future" not in titles and "Because you liked Back to the Future" in picks.inner_text(), f"{name}: Picked for you has another one like it, not the one they rated")
            check(page.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{name}: nothing sticks out sideways")
            page.wait_for_timeout(500)
            page.screenshot(path=str(OUT / f"picks-{name}.png"))
            page.get_by_role("button", name="Collections").click()
            check(not picks.is_visible(), f"{name}: not on the Collections tab")
            page.goto(base + "/#/movie/5")
            stars.wait_for()
            stars.get_by_role("button", name="4 stars").click()
            expect(stars.locator(".star.on")).to_have_count(0)
            check(True, f"{name}: the same star again takes it off")
            page.goto(base + "/#/show/11")
            stars.wait_for()
            stars.get_by_role("button", name="5 stars").click()
            expect(stars.locator(".star.on")).to_have_count(5)
            stars.get_by_role("button", name="5 stars").click()
            expect(stars.locator(".star.on")).to_have_count(0)
            page.wait_for_timeout(400)
            ctx.close()

        # ---------- TV web app ----------
        start, _ = call("/api/tv/pair/start", {"deviceName": "Den"})
        _, ck = call("/api/login", {"username": "tanner", "password": "correct-horse-battery"})
        call("/api/tvs/link", {"code": start["code"]}, ck.split(";")[0])
        got, _ = call("/api/tv/pair/poll", {"pairId": start["pairId"], "poll": start["poll"]})
        req = urllib.request.Request(base + "/api/tv/welcome", data=b"{}", headers={"Authorization": f"Bearer {got['token']}", "Content-Type": "application/json", "X-SignalBox": "1"})
        urllib.request.urlopen(req)
        ctx = b.new_context(viewport={"width": 1920, "height": 1080})
        art(ctx)
        ctx.add_init_script("try { localStorage.setItem('sbtv', JSON.stringify(%s)) } catch (e) {}" % json.dumps({"token": got["token"], "mediaKey": got["mediaKey"], "shared": False}))
        page = ctx.new_page()
        page.set_default_timeout(8000)
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(base + "/tv/" + (("?oldtv=1") if os.environ.get("TV_OLD") else ""))
        page.wait_for_selector("#splash", state="detached", timeout=15000)
        page.wait_for_timeout(1500)
        for _ in range(4):  # the first-run questions, if it still asks something
            if page.locator(".rows .card").count():
                break
            page.keyboard.press("Enter")
            page.wait_for_timeout(700)
        page.wait_for_selector(".rows .card")
        check(page.locator("h2", has_text="Picked for you").count() == 0, "TV: no Picked for you row yet")

        def on():
            return page.evaluate("(() => { const o = [...document.querySelectorAll('.on')].filter((e) => e.offsetParent !== null).pop(); return o ? (o.getAttribute('aria-label') || o.textContent).trim() : ''; })()")

        def press(k, n=1):
            for _ in range(n):
                page.keyboard.press(k)
                page.wait_for_timeout(180)

        page.locator(".rows .card", has_text="Back to the Future").first.evaluate("(e) => e.click()")  # not the mouse: hovering moves the highlight too
        page.wait_for_selector('[data-key="rate"]')
        page.wait_for_timeout(500)
        for _ in range(12):
            if on() == "Rate it":
                break
            press("ArrowRight")
        check(on() == "Rate it", f"TV: the remote reaches Rate it ({on()})")
        press("Enter")
        check(on() == "3 stars" and page.locator(".star.lit").count() == 3, "TV: it opens on the middle star")
        press("ArrowRight", 2)
        check(page.locator(".star.lit").count() == 5, "TV: the stars fill up as you go")
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "stars-tv.png"))
        press("Enter")
        page.wait_for_selector('[aria-label="Your rating: 5 of 5"]')
        page.wait_for_timeout(400)
        check(on() == "Your rating: 5 of 5", f"TV: back on the button, which says so ({on()})")
        press("Backspace")
        page.wait_for_selector(".row:has(h2:text('Picked for you'))")
        r = page.locator(".row", has=page.locator("h2", has_text="Picked for you"))
        check("Paddington in Peru" in r.inner_text(), "TV: Home has Picked for you")
        for _ in range(12):
            if page.evaluate("(() => { const o = document.querySelector('.on'); const r = o && o.closest('.row'); return r ? r.querySelector('h2').textContent : ''; })()") == "Picked for you":
                break
            press("ArrowDown")
        page.wait_for_timeout(700)
        check("Because you liked Back to the Future" in page.locator(".hero").first.inner_text(), "TV: and says why")
        page.screenshot(path=str(OUT / "picks-tv.png"))
        page.goto(base + "/tv/")
        page.wait_for_selector(".rows .card")
        page.wait_for_timeout(2500)
        page.locator(".rows .card", has_text="Back to the Future").first.evaluate("(e) => e.click()")  # not the mouse: hovering moves the highlight too
        page.wait_for_selector('[aria-label="Your rating: 5 of 5"]')
        page.locator('[data-key="rate"]').evaluate("(e) => e.click()")
        page.wait_for_timeout(300)
        press("ArrowDown")
        check(on() == "Remove my rating", f"TV: down is Remove my rating ({on()})")
        press("Enter")
        page.wait_for_selector('[aria-label="Rate it"]')
        check(True, "TV: and it's gone")
        ctx.close()
        b.close()
finally:
    proc.terminate()

check(not errs, f"no script errors {errs[:3]}")
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
