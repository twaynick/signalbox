"""Browser check for the small movements (public/motion.js): they answer a press, they end, and they stay away when the device asks.

Run:  python3 tests/ui_motion.py [out-dir]
"""
import json
import subprocess
import sys
import os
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


# Notes everything that's put on the page or animated, so a movement of 0.2 s can't be missed
SPY = """() => { sessionStorage.setItem('sb.drawn', '1'); window.moved = []; const was = Element.prototype.animate;
  Element.prototype.animate = function (f, o) { window.moved.push(String(this.className && this.className.baseVal !== undefined ? 'svg' : this.className || this.tagName)); return was.call(this, f, o); }; }"""

srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_ART="1", SB_MEDIA="1"))
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        for calm in (False, True):
            tag = "less motion" if calm else "web"
            ctx = b.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce" if calm else "no-preference")
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[1])))
            ctx.add_init_script(f"({SPY})()")
            p = ctx.new_page()
            errs = []
            p.on("pageerror", lambda e: errs.append(str(e)))
            p.goto(base)
            p.fill("#user", "tanner"); p.fill("#pw", "correct-horse-battery"); p.click("button[type=submit]")
            p.wait_for_selector("main")
            p.goto(base + "/#/library?tab=movies")
            card = p.locator('.pgrid a.pcard[href="#/movie/2"]')
            card.wait_for()
            p.wait_for_timeout(900)
            check(p.locator("img.coming:visible").evaluate_all("(l) => l.filter((i) => i.complete).length") == 0, f"{tag}: every picture that has loaded can be seen")
            p.evaluate("moved = []")
            card.click()
            p.wait_for_selector(".dhero")
            p.wait_for_timeout(80)
            seen = p.evaluate("moved")
            check(("flying-cover" in seen) != calm, f"{tag}: the poster grows into the page: {not calm}")
            p.wait_for_timeout(700)
            check(p.locator(".flying-cover").count() == 0, f"{tag}: and nothing of it is left")
            check(p.locator(".dhero").evaluate("(e) => [...e.children].every((x) => getComputedStyle(x).opacity === '1')"), f"{tag}: the words are all there")
            # Watched: the page is drawn again, and only the button moves
            p.evaluate("moved = []")
            was = p.locator('.dbtns [aria-label^="Mark "]').get_attribute("aria-label")
            p.locator('.dbtns [aria-label^="Mark "]').click()
            p.wait_for_function("1") if False else p.wait_for_timeout(900)
            now = p.locator('.dbtns [aria-label^="Mark "]').get_attribute("aria-label")
            check(was != now, f"{tag}: watched changed")
            if now == "Mark watched":
                p.evaluate("moved = []"); p.locator('.dbtns [aria-label="Mark watched"]').click(); p.wait_for_timeout(900)
            seen = p.evaluate("moved")
            check(any("seen" in m for m in seen) != calm and "H1" not in seen, f"{tag}: the check answers, the page itself stays put {seen[:4]}")
            p.evaluate("moved = []")
            p.go_back()
            card.wait_for()
            p.wait_for_timeout(1000)
            check(("flying-cover" in p.evaluate("moved")) != calm, f"{tag}: going back puts the poster where it was: {not calm}")
            check(p.locator(".flying-cover").count() == 0, f"{tag}: and it's gone after that")
            # A pop-up: there at once for the keyboard, gone when it's closed
            p.goto(base + "/#/movie/2")
            p.wait_for_selector(".menu-wrap .more")
            p.click(".menu-wrap .more")
            check(p.locator(".menu:visible").count() == 1, f"{tag}: the menu opens")
            p.get_by_role("menuitem", name="Delete files").click()
            p.wait_for_selector("dialog.sheet[open]")
            p.wait_for_timeout(350)
            check(p.locator("dialog.sheet").evaluate("(e) => getComputedStyle(e).opacity") == "1" and p.locator(".menu:visible").count() == 0, f"{tag}: the pop-up is up and the menu is gone")
            p.keyboard.press("Escape")
            p.wait_for_timeout(450)
            check(p.locator("dialog").count() == 0, f"{tag}: and Escape takes it away")
            # The player says what a press did
            p.goto(base + "/#/watch/movie/2?from=0")
            p.wait_for_selector(".watch video")
            p.wait_for_function if False else p.wait_for_timeout(2500)
            p.evaluate("moved = []")
            p.keyboard.press("ArrowRight")
            p.wait_for_timeout(100)
            check(p.locator(".vmark").text_content() == "+10", f"{tag}: the player shows how far it skipped")
            p.wait_for_timeout(700)
            check(p.locator(".vmark").evaluate("(e) => getComputedStyle(e).opacity") == "0", f"{tag}: for a moment")
            # ---- The second set (0.126.0) ----
            seen = lambda: p.evaluate("moved")
            has = lambda name: any(name in m.split() for m in seen())
            opened = lambda sel: p.locator(sel).evaluate("(e) => getComputedStyle(e).opacity") == "1"
            # Back out of the player: the page comes up out of the black
            p.evaluate("moved = []")
            p.click(".watch .vtop a.vbtn")
            p.wait_for_selector(".dhero")
            check(has("blackout") != calm, f"{tag}: leaving the player goes through black: {not calm}")
            p.wait_for_timeout(700)
            check(p.locator(".blackout").count() == 0 and p.locator(".watch").count() == 0, f"{tag}: and nothing of it stays")
            # Play: down to black, the player is there from the start
            p.evaluate("moved = []")
            p.locator(".dbtns .play").first.click()
            p.wait_for_selector(".watch video")
            check((has("blackout") and has("watch")) != calm, f"{tag}: Play dims into the movie: {not calm}")
            p.wait_for_timeout(900)
            check(p.locator(".blackout").count() == 0 and p.evaluate("document.getElementById('app').children.length") == 1 and opened(".watch"), f"{tag}: then there's only the player")
            # A page that can't open its player doesn't stay black
            p.goto(base + "/#/library?tab=movies")
            p.wait_for_selector(".libtabs")
            p.evaluate("location.hash = '#/watch/movie/99999'")
            p.wait_for_selector(".err-line")
            p.wait_for_timeout(700)
            check(p.locator(".blackout").count() == 0 and p.locator(".err-line").is_visible(), f"{tag}: a movie that isn't there says so, not a black page")
            # Tabs
            p.goto(base + "/#/library?tab=movies")
            p.wait_for_selector(".pgrid .pcard")
            p.wait_for_timeout(300)
            p.evaluate("moved = []")
            for t in ("Shows", "All", "Movies", "Shows"):
                p.locator(".libtabs button").filter(has_text=t).click()
            p.wait_for_selector('.pgrid a[href="#/show/10"]')
            check(has("tab-slide") != calm, f"{tag}: the highlight slides to the next tab: {not calm}")
            p.wait_for_timeout(600)
            check(p.locator(".tab-slide, .sliding").count() == 0 and opened(".pgrid"), f"{tag}: and it's the tab's own again")
            check(p.locator(".libtabs [aria-pressed=true]").inner_text().strip().lower() == "shows", f"{tag}: on the tab pressed last")
            # Downloads: a line that goes closes the gap, and the rest keep their order
            p.goto(base + "/#/downloads")
            p.wait_for_selector(".dl-row")
            p.wait_for_timeout(400)
            names = p.locator(".dl-name").all_inner_texts()
            p.evaluate("moved = []")
            p.locator('.dl-row [aria-label^="Remove"]').nth(1).click()
            p.locator("dialog[open] button[type=submit]").click()
            p.wait_for_timeout(150)
            p.wait_for_function if False else p.wait_for_timeout(1200)
            check(has("dl-row") != calm, f"{tag}: a removed download closes its gap: {not calm}")
            gone = p.locator(".dl-row [aria-label^='Remove']").count()
            check(p.locator(".dl-name").all_inner_texts() == names[:1] + names[2:] and gone == len(names) - 1, f"{tag}: the others are all there, in order")
            check(p.locator("[data-leaving]").count() == 0, f"{tag}: and it's really gone")
            # Settings: a service opens and closes
            p.goto(base + "/#/settings/services")
            svc = p.locator("details.svc").nth(1)
            svc.wait_for()
            p.wait_for_timeout(500)
            shut = svc.bounding_box()["height"]
            p.evaluate("moved = []")
            svc.locator("summary").click()
            p.wait_for_timeout(500)
            check(svc.evaluate("(e) => e.open") and svc.bounding_box()["height"] > shut + 40, f"{tag}: a service in Settings opens")
            check(has("svc") != calm, f"{tag}: smoothly: {not calm}")
            svc.locator("summary").click()
            p.wait_for_timeout(500)
            check(not svc.evaluate("(e) => e.open") and abs(svc.bounding_box()["height"] - shut) < 1.5 and not svc.evaluate("(e) => e.style.overflow"), f"{tag}: and closes to what it was")
            svc.locator("summary").click(); p.wait_for_timeout(60); svc.locator("summary").click(); p.wait_for_timeout(60); svc.locator("summary").click()
            p.wait_for_timeout(500)
            check(svc.evaluate("(e) => e.open"), f"{tag}: three quick presses leave it open")
            # Home: a light
            p.goto(base + "/#/")
            tile = p.locator("[data-card=home] .ha-tile[data-light]").filter(has_text="Porch")
            tile.wait_for()
            tile.scroll_into_view_if_needed()
            p.wait_for_timeout(1500)
            on = "on" in tile.get_attribute("class").split()
            p.evaluate("moved = []")
            tile.locator("button").click()
            p.wait_for_timeout(1300)
            check(("on" in tile.get_attribute("class").split()) != on, f"{tag}: the light changed")
            check(any(m.startswith("ha-tile") for m in seen()) != calm, f"{tag}: and its tile answers: {not calm}")
            check(p.locator(".ha-wash").count() == 0 and tile.locator("button").get_attribute("aria-pressed") == str(not on).lower(), f"{tag}: the tile is as it always was after that")
            if on:
                tile.locator("button").click(); p.wait_for_timeout(300)
            # A poster on the dashboard, and back: the page keeps all its buttons
            edit = p.locator(".btn.ghost").filter(has_text="Edit layout")
            poster = p.locator('main a[href^="#/movie/"]:has(.poster img), main a[href^="#/show/"]:has(.poster img)').first
            poster.scroll_into_view_if_needed()
            p.wait_for_timeout(600)
            edit.wait_for()
            poster.dispatch_event("click")
            p.wait_for_selector(".dhero")
            p.wait_for_timeout(500)
            p.go_back()
            edit.wait_for()
            p.wait_for_timeout(1200)
            check(edit.count() == 1, f"{tag}: back on the dashboard, its buttons are all there")
            check(p.locator(".hero .glow").first.evaluate("(e) => getComputedStyle(e).position") == "static", f"{tag}: and so is its headline")
            # The bell: once for something new
            more = {"n": 0}

            def alerts(route):
                r = route.fetch(); d = r.json()
                for a in d["alerts"]:
                    a["new"] = False
                d["alerts"] = [{"key": f"test-{i}", "level": "warn", "title": f"Test {i}", "new": True} for i in range(more["n"])] + d["alerts"]
                d["unseen"] = more["n"]
                route.fulfill(response=r, json=d)

            ctx.route("**/api/alerts", alerts)
            rings = []
            for n in (0, 1, 1, 2):
                more["n"] = n
                p.evaluate("moved = []")
                p.goto(base + ("/#/list" if "/#/list" not in p.url else "/#/requests"))
                p.wait_for_timeout(900)
                rings.append(has("count"))
            check(rings == [False, not calm, False, not calm], f"{tag}: the bell rings once for each new alert {rings}")
            # The small player for a book and the full page
            p.goto(base + "/#/book/li_1")
            p.locator(".btn.primary.big").click()
            p.wait_for_selector("#player .mini")
            p.wait_for_timeout(500)
            p.goto(base + "/#/books")
            p.wait_for_timeout(700)
            p.evaluate("moved = []")
            p.click("#player .mini .who")
            p.wait_for_selector(".np-cover")
            check((has("flying-cover") and has("np-grid")) != calm, f"{tag}: the small player opens into the page: {not calm}")
            p.wait_for_timeout(1700)
            check(p.locator(".flying-cover").count() == 0 and p.locator(".np-cover .poster").evaluate("(e) => getComputedStyle(e).visibility") == "visible", f"{tag}: the cover is in its place")
            p.evaluate("moved = []")
            p.click(".np-back")
            p.wait_for_selector("#player .mini:visible")
            p.wait_for_timeout(80)
            check(has("flying-cover") != calm, f"{tag}: and back into the small player: {not calm}")
            p.wait_for_timeout(1700)
            check(p.locator(".flying-cover").count() == 0 and p.locator("#player .mini .poster").evaluate("(e) => getComputedStyle(e).visibility") == "visible", f"{tag}: where it stays")
            check(errs == [], f"{tag}: no errors {errs}")
            ctx.close()
        # ---- The TV page: tabs and Play ----
        for calm in (False, True):
            tag = "TV, less motion" if calm else "TV"
            ctx = b.new_context(viewport={"width": 1280, "height": 720}, reduced_motion="reduce" if calm else "no-preference")
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[1])))
            ctx.add_init_script(f"({SPY})()")
            p = ctx.new_page()
            errs = []
            p.on("pageerror", lambda e: errs.append(str(e)))

            def k(key, n=1, ms=250):
                for _ in range(n):
                    p.keyboard.press(key)
                    p.wait_for_timeout(ms)

            has = lambda name: any(name in m.split() for m in p.evaluate("moved"))
            p.goto(base + "/tv/")
            p.wait_for_timeout(2000)
            k("Enter")
            p.wait_for_selector("#tv-user")
            p.keyboard.type("tanner"); k("Enter"); p.keyboard.type("correct-horse-battery"); k("Enter")
            p.wait_for_timeout(1500)
            for _ in range(6):
                if p.query_selector(".welcome"):
                    k("Escape", ms=500)
            p.wait_for_timeout(1500)
            k("ArrowLeft"); k("ArrowDown", 3); k("Enter", ms=1800); k("ArrowUp")
            check(p.locator(".tabs .btn.on").count() == 1, f"{tag}: on the Library's tabs")
            p.evaluate("moved = []")
            k("ArrowRight", 3, 50); k("ArrowLeft", 2, 50)
            check(has("tab-slide") != calm, f"{tag}: the highlight slides: {not calm}")
            p.wait_for_timeout(500)
            check(p.locator(".tab-slide, .sliding").count() == 0 and p.locator(".tabs .btn.on").inner_text().strip().lower() == "movies", f"{tag}: and ends on the right tab")
            k("Enter", ms=1500); k("ArrowDown"); k("Enter", ms=1500)
            check(p.locator(".btn.on").last.inner_text().strip().lower() == "play", f"{tag}: on Play")
            p.evaluate("moved = []")
            k("Enter", ms=60)
            check((p.locator(".screen.going").count() == 1) != calm and has("player") != calm, f"{tag}: Play dims into the movie: {not calm}")
            p.wait_for_timeout(1200)
            check(p.locator(".screen.going").count() == 0 and p.locator(".player").evaluate("(e) => getComputedStyle(e).opacity") == "1", f"{tag}: then there's only the player")
            k("Escape", ms=60)
            check((p.locator(".blackout").count() == 1) != calm, f"{tag}: and out through black: {not calm}")
            p.wait_for_timeout(600)
            check(p.locator(".blackout").count() == 0 and p.locator(".btn.on:visible").last.inner_text().strip().lower() in ("play", "resume"), f"{tag}: back on Play")
            check(errs == [], f"{tag}: no errors {errs}")
            ctx.close()
        # ---- A long card on a phone ----
        ctx = b.new_context(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True)
        ctx.route("**/api/uptime", lambda r: r.fulfill(json={"monitors": [{"name": f"Monitor {i}", "status": "up", "ms": 3, "uptime24h": 100, "source": "uptimekuma"} for i in range(14)], "errors": [], "up": 14, "down": 0, "total": 14, "certsSoon": []}))
        ctx.add_init_script(f"({SPY})()")
        p = ctx.new_page()
        p.goto(base)
        p.fill("#user", "tanner"); p.fill("#pw", "correct-horse-battery"); p.click("button[type=submit]")
        card = p.locator("[data-card=uptime]")
        card.locator(".mon").nth(13).wait_for(state="attached")
        p.wait_for_timeout(2500)
        low = card.bounding_box()["height"]
        heights = []
        for _ in range(2):
            p.evaluate("moved = []")
            card.locator(".card-fold").click()
            p.wait_for_timeout(90)
            heights.append(card.bounding_box()["height"])
            p.wait_for_timeout(600)
            heights.append(card.bounding_box()["height"])
        check(low < heights[0] < heights[1] - 2, f"phone: a long card grows open {low} {heights}")
        check(low + 2 < heights[2] < heights[1] and abs(heights[3] - low) < 1.5, "phone: and folds back to what it was")
        ctx.close()
        b.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
