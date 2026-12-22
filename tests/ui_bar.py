"""Browser check for the phone's bottom bar: the automatic one, picking buttons, More, and a member's own bar.

Run:  python3 tests/ui_bar.py [out-dir]
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def phone(b, base, user, pw, **kw):
    ctx = b.new_context(**{"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True, "device_scale_factor": 2, **kw})
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()
    expect(page.locator("header .me")).to_be_visible()
    return ctx, page, errs


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx, ph, errs = phone(b, base, "tanner", "correct-horse-battery")
        bar = ph.locator(".tabbar .tab > span:not(.count)")
        more = ph.locator(".tabbar").get_by_role("button", name="More")
        expect(bar).to_have_text(["Home", "Library", "Music", "Photos", "More"])
        expect(more.locator(".count")).to_have_text("6")
        check(True, "automatic bar as before, and More shows the requests waiting")

        # More → Choose buttons lands on the card
        more.tap()
        expect(ph.locator("#more-sheet a")).to_have_text(["Watchlist", "Requests", "Books", "Account", "Downloads", "Settings", "Choose buttons"])
        ph.screenshot(path=str(OUT / "77-more.png"))
        ph.get_by_role("link", name="Choose buttons").tap()
        card = ph.locator("#bar-card")
        expect(card).to_be_in_viewport()
        ph.wait_for_timeout(1000)
        y = card.bounding_box()["y"]
        check(0 <= y < 200, f"the card is at the top of the screen ({y})")
        expect(ph.locator("#bar-more button:not(:disabled)")).to_have_count(0)
        expect(card).to_contain_text("The bar is full")

        # Swap Music and Photos for Watchlist and Requests; the real bar follows
        for name in ["Music", "Photos"]:
            ph.get_by_role("button", name=f"Take {name} out of the bar").tap()
        for name in ["Requests", "Watchlist"]:
            ph.get_by_role("button", name=f"Put {name} in the bar").tap()
        expect(bar).to_have_text(["Home", "Library", "Requests", "Watchlist", "More"])
        ph.get_by_role("button", name="Move Watchlist up").tap()
        expect(bar).to_have_text(["Home", "Library", "Watchlist", "Requests", "More"])
        check(ph.evaluate("document.activeElement.getAttribute('aria-label')") == "Move Watchlist up", "the arrow keeps the focus")
        expect(ph.locator(".tabbar").get_by_role("link", name="Requests").locator(".count")).to_have_text("6")
        expect(more.locator(".count")).to_have_count(0)
        check(ph.evaluate("document.documentElement.scrollWidth <= 390"), "no sideways scroll")
        for x in ph.locator("#bar-card button").all():
            r = x.bounding_box()
            if r["x"] < 0 or r["x"] + r["width"] > 390:
                check(False, "a button runs off the card")
        ph.wait_for_timeout(500)
        ph.screenshot(path=str(OUT / "77-bottom-bar.png"))

        # Saved: still there after a reload, and on another phone
        ph.reload()
        expect(bar).to_have_text(["Home", "Library", "Watchlist", "Requests", "More"])
        ctx2, ph2, _ = phone(b, base, "tanner", "correct-horse-battery")
        expect(ph2.locator(".tabbar .tab > span:not(.count)")).to_have_text(["Home", "Library", "Watchlist", "Requests", "More"])
        ctx2.close()
        ph.locator(".tabbar").get_by_role("link", name="Watchlist").tap()
        expect(ph.locator(".tabbar .tab.on")).to_have_text("Watchlist")
        more.tap()
        expect(ph.locator("#more-sheet a")).to_have_text(["Music", "Photos", "Books", "Account", "Downloads", "Settings", "Choose buttons"])
        ph.keyboard.press("Escape")
        expect(ph.locator("#more-sheet")).to_be_hidden()

        # Down to one, then a page that isn't there right now is kept
        ph.goto(f"{base}/#/account?bar=1")
        for name in ["Library", "Watchlist", "Requests"]:
            ph.get_by_role("button", name=f"Take {name} out of the bar").tap()
        expect(ph.get_by_role("button", name="Take Home out of the bar")).to_be_disabled()
        ph.evaluate("api('/me/bar', { method: 'POST', body: { bar: ['home', 'offline', 'music'] } })") if ph.evaluate("typeof api") == "function" else ctx.request.post(f"{base}/api/me/bar", data={"bar": ["home", "offline", "music"]}, headers={"X-SignalBox": "1"})
        ph.reload()
        expect(bar).to_have_text(["Home", "Music", "More"])
        with ph.expect_response("**/api/me/bar"):
            ph.get_by_role("button", name="Move Music up").tap()
        check(ctx.request.get(f"{base}/api/me").json()["bar"] == ["music", "home", "offline"], "a button for a page that's away is kept")

        # Account can have a button, and lights up there
        ph.get_by_role("button", name="Put Account in the bar").tap()
        expect(ph.locator(".tabbar .tab.on")).to_have_text("Account")
        with ph.expect_response("**/api/me/bar"):
            ph.get_by_role("button", name="Back to automatic").tap()
        expect(bar).to_have_text(["Home", "Library", "Music", "Photos", "More"])
        expect(ph.get_by_role("button", name="Back to automatic")).to_have_count(0)
        check(not errs, f"no errors {errs}")
        ctx.close()

        # A member: their own pages, untouched by the admin's pick
        ctx, ph, errs = phone(b, base, "mom", "mom-password-1")
        names = ph.locator(".tabbar .tab > span:not(.count)").all_text_contents()
        check(names[-1] == "More" and "Requests" not in names, f"member's bar: {names}")
        ph.goto(f"{base}/#/account?bar=1")
        expect(ph.locator("#bar-card")).not_to_contain_text("Downloads")
        ph.get_by_role("button", name="Take Music out of the bar").tap()
        ph.get_by_role("button", name="Put Account in the bar").tap()
        expect(ph.locator(".tabbar .tab.on")).to_have_text("Account")
        check(not errs, f"member: no errors {errs}")
        ctx.close()

        # On a computer the card is there too, without the bar
        ctx, pc, errs = phone(b, base, "tanner", "correct-horse-battery", viewport={"width": 1280, "height": 900}, has_touch=False, is_mobile=False, device_scale_factor=1)
        pc.goto(f"{base}/#/account?bar=1")
        expect(pc.locator("#bar-card")).to_be_in_viewport()
        expect(pc.locator(".tabbar")).to_be_hidden()
        pc.wait_for_timeout(500)
        pc.screenshot(path=str(OUT / "77-bottom-bar-computer.png"))
        ctx.close()
        b.close()
finally:
    dev.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
