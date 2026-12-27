"""Browser check for "Home rows": the page in the TV web app, driven with arrow keys, and the card under Account on the web.

Run:  python3 tests/ui_tvrows.py [out-dir]
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests" / "roku"))
from drive import art_png  # noqa: E402  (made-up posters, same as the Roku screenshots)

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
OLD = "&oldtv=1" if os.environ.get("TV_OLD") else ""
H = {"X-SignalBox": "1"}
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=dict(os.environ, SB_MOCK_ART="1"))
base = json.loads(proc.stdout.readline())["base"]
errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        def context(**kw):
            ctx = b.new_context(**kw)
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            page = ctx.new_page()
            page.set_default_timeout(10000)
            page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
            page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
            return ctx, page

        # ---- The TV ----
        web, w = context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        w.goto(base)
        w.fill("#user", "tanner")
        w.fill("#pw", "correct-horse-battery")
        w.get_by_role("button", name="Sign in").click()
        expect(w.locator("header .me")).to_be_visible()
        web.request.post(f"{base}/api/me/avatar", data={"avatar": "fox"}, headers=H)

        tvc, t = context(viewport={"width": 1920, "height": 1080})
        start = tvc.request.post(f"{base}/api/tv/pair/start", data={"deviceName": "Den TV"}, headers=H).json()
        web.request.post(f"{base}/api/tvs/link", data={"code": start["code"]}, headers=H)
        got = tvc.request.post(f"{base}/api/tv/pair/poll", data={"pairId": start["pairId"], "poll": start["poll"]}, headers=H).json()
        auth = {**H, "Authorization": f"Bearer {got['token']}"}
        tvc.request.post(f"{base}/api/tv/welcome", data={}, headers=auth)
        tvc.add_init_script(f"localStorage.setItem('sbtv', {json.dumps(json.dumps(got))})")

        def k(key, n=1):
            for _ in range(n):
                t.keyboard.press(key)
                t.wait_for_timeout(200)

        def on():
            return t.evaluate("(() => { const o = [...document.querySelectorAll('.on')].filter((e) => e.offsetParent !== null).pop(); return o ? [(o.closest('.hr') || { dataset: {} }).dataset.id || '', o.textContent.trim()] : null; })()")

        def titles():
            return t.locator(".rows .row h2").all_text_contents()

        t.goto(base + "/tv/?x=1" + OLD)
        t.wait_for_selector(".rows .row")
        usual = titles()
        print("     usual:", usual)
        check(usual[:3] == ["Continue watching", "Recently added movies", "Recently added shows"], "the usual order")

        def open_rows():
            t.locator(".rail").get_by_text("Settings").first.evaluate("(e) => (e.closest('.ri') || e).click()")
            t.wait_for_selector(".rowsbtn")
            t.locator(".rowsbtn").evaluate("(e) => e.click()")
            t.wait_for_selector(".hr")
            t.wait_for_timeout(300)

        def go_home():
            t.keyboard.press("Escape")
            t.wait_for_timeout(300)
            t.locator(".rail").get_by_text("Home", exact=True).first.evaluate("(e) => (e.closest('.ri') || e).click()")
            t.wait_for_selector(".rows .row, .rows .empty")
            t.wait_for_timeout(300)

        open_rows()
        check(on() == ["continue", "Shown"], f"starts on the first line {on()}")
        t.screenshot(path=str(OUT / "tv-home-rows.png"))
        k("ArrowRight")
        check(on() == ["continue", "Down"], f"Up is off on the first line, so right goes to Down {on()}")
        k("Enter")
        check(on() == ["continue", "Down"], f"the highlight goes along with the row {on()}")
        k("ArrowDown", 2)
        check(on() == ["list", "Down"], f"down stays in the column {on()}")
        k("ArrowLeft", 2)
        k("Enter")
        check(on() == ["list", "Hidden"], f"hidden {on()}")
        n = t.locator(".hr").count()
        last = t.locator(".hr").last.get_attribute("data-id")
        k("ArrowDown", n - 4)
        k("ArrowRight")
        k("Enter")
        check(on()[0] == last, f"the last one moved up {on()}")
        # All the way down and back up: everything fits or scrolls into view
        k("ArrowDown", 3)
        check(on()[1] == "Back to the usual rows", f"the button under the rows {on()}")
        box = t.locator(".hr-list + .actions .btn").bounding_box()
        check(box["y"] + box["height"] <= 1080, "and it's on the screen")
        t.screenshot(path=str(OUT / "tv-home-rows-changed.png"))
        go_home()
        now = titles()
        print("     now:  ", now)
        check(now[:2] == ["Recently added movies", "Continue watching"], "Home follows")
        check("Watchlist" not in now and len(now) == len(usual) - 1, "without the hidden row")
        t.screenshot(path=str(OUT / "tv-home-after.png"))

        # ---- The same rows on the web ----
        w.goto(f"{base}/#/account")
        card = w.locator("#tv-rows")
        card.locator("summary").tap()
        names = card.locator(".bar-row b")
        expect(names.first).to_have_text("Recently added movies")
        expect(card.locator("summary .lbl")).to_have_text("Your own")
        expect(card.get_by_role("button", name="Show Watchlist")).to_be_visible()
        with w.expect_response("**/api/me/tv-rows"):
            card.get_by_role("button", name="Show Watchlist").tap()
        with w.expect_response("**/api/me/tv-rows"):
            card.get_by_role("button", name="Move Watchlist up").tap()
        check(w.evaluate("document.activeElement.getAttribute('aria-label')") == "Move Watchlist up", "the arrow keeps the focus")
        check(w.evaluate("document.documentElement.scrollWidth <= 390"), "no sideways scroll on a phone")
        for x in card.locator("button").all():
            r = x.bounding_box()
            if r["x"] < 0 or r["x"] + r["width"] > 390:
                check(False, "a button runs off the card")
        card.scroll_into_view_if_needed()
        w.wait_for_timeout(500)
        card.screenshot(path=str(OUT / "web-home-rows.png"))
        t.reload()
        t.wait_for_selector(".rows .row")
        check("Watchlist" in titles(), "the TV has the Watchlist again")

        # Quick taps end up in the right order on the server
        for _ in range(3):
            card.locator('[data-row="list"] [data-do="down"]').tap()
        w.wait_for_timeout(800)
        server = [r["id"] for r in web.request.get(f"{base}/api/me/tv-rows").json()["rows"]]
        shown = card.locator(".bar-row").evaluate_all("(l) => l.map((e) => e.dataset.row)")
        check(server == shown, f"saved as shown {server} {shown}")

        # Down to one row: it can't be hidden, and an empty Home says why
        ids = server
        web.request.post(f"{base}/api/me/tv-rows", data={"order": ids, "off": [i for i in ids if i != "list"]}, headers=H)
        w.reload()
        card.locator("summary").tap()
        expect(card.get_by_role("button", name="Hide Watchlist")).to_be_disabled()
        open_rows()
        t.locator('.hr[data-id="list"] .hr-on').evaluate("(e) => e.click()")
        t.wait_for_timeout(200)
        check(t.locator('.hr[data-id="list"] .hr-on').text_content() == "Shown", "the last one can't be hidden on the TV either")
        with w.expect_response("**/api/me/tv-rows"):
            card.get_by_role("button", name="Back to the usual rows").tap()
        expect(names.first).to_have_text("Continue watching")
        expect(card.locator("summary .lbl")).to_have_text("The usual")
        t.locator(".hr-list + .actions .btn").evaluate("(e) => e.click()")
        t.wait_for_timeout(500)
        go_home()
        check(titles() == usual, f"back to the usual rows {titles()}")
        check(not errs, f"no errors {errs}")
        b.close()
finally:
    proc.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
