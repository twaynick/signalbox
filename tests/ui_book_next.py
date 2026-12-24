"""Browser check for audiobooks in a series: the book's page, and the next one starting when one ends.

Run:  python3 tests/ui_book_next.py [out-dir]
"""
import json
import os
import re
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


def open_as(b, base, **kw):
    ctx = b.new_context(**kw)
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    expect(page.locator("header .me")).to_be_visible()
    return ctx, page, errs


def fits(page, what):
    w = page.evaluate("document.scrollingElement.scrollWidth - innerWidth")
    check(w <= 1, f"{what}: no sideways scroll ({w})")


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env={**os.environ, "SB_MEDIA": "1"})
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        # A series: the other books are on the page, and the next one starts when this one ends
        ctx, page, errs = open_as(b, base, viewport={"width": 1180, "height": 820})
        page.goto(base + "/#/book/li_1")
        row = page.get_by_role("region", name="More in The Long Shelf")
        expect(row.locator(".pcard")).to_have_count(3)
        check([re.search(r"Book \d+", t)[0] for t in row.locator(".pcard").all_inner_texts()] == ["Book 1", "Book 2", "Book 10"], "the series is in order")
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "book-series.png"), full_page=True)
        page.get_by_role("button", name="Mark as finished").click()
        expect(page.get_by_role("button", name="Mark as not finished")).to_be_visible()
        expect(page.locator(".btn.primary.big")).to_have_text("▶ Play again")
        page.reload()
        page.get_by_role("button", name="Mark as not finished").click()
        expect(page.locator(".btn.primary.big")).to_have_text("▶ Play")
        page.locator(".chap").nth(3).click()  # the last chapter: 45 to 60 seconds
        expect(page.locator(".chap.on")).to_contain_text("Chapter 4")
        expect(page.locator("main")).to_contain_text(re.compile(r"7[6-9]% ·"))  # it follows along without a reload
        page.locator("#player .poster").click()
        np = page.locator(".np")

        def to_end():
            np.get_by_role("slider").evaluate("(r) => { r.value = r.max - 1.5; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }")

        to_end()
        card = np.locator(".np-next")
        expect(card).to_be_visible(timeout=10000)
        expect(card).to_contain_text("Dungeon Crawler Carl")
        check(re.search(r"Next in \d+ s", card.inner_text(), re.I) is not None, "a countdown to the next book")
        page.screenshot(path=str(OUT / "book-next.png"))
        card.get_by_role("button", name="Not now").click()
        expect(card).to_be_hidden()
        expect(np).to_contain_text("You've finished this book")
        page.wait_for_timeout(11000)
        expect(np.locator("h1")).to_have_text("Project Hail Mary")
        check(True, "Not now: it stays where it is")
        page.goto(base + "/#/book/li_1")
        page.locator(".chap").nth(3).click()
        page.locator("#player .poster").click()
        to_end()
        np.get_by_label("Sleep timer").select_option("30")
        expect(card).to_be_visible(timeout=10000)
        expect(np.locator("h1")).to_have_text("Dungeon Crawler Carl", timeout=15000)
        expect(np.get_by_role("button", name="Pause", exact=True)).to_be_visible()
        check(True, "the next book plays by itself, and the page shows it")
        expect(np).to_contain_text(re.compile("Sleep in (29|30) min", re.I))
        check(True, "a sleep timer carries on into the next book")
        page.goto(base + "/#/book/li_1")
        expect(page.locator(".btn.primary.big")).to_have_text("▶ Play again")
        check(True, "the first one is finished")

        # Turned off
        page.goto(base + "/#/account")
        sw = page.get_by_text("Play the next book in a series by itself")
        sw.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / "book-setting.png"))
        with page.expect_response("**/me/play"):
            sw.click()
        page.goto(base + "/#/book/li_1")
        page.locator(".chap").nth(3).click()
        page.locator("#player .poster").click()
        to_end()
        expect(np).to_contain_text("You've finished this book", timeout=10000)
        page.wait_for_timeout(1500)
        check(card.is_hidden(), "turned off: no countdown")
        page.request.post(base + "/api/me/play", data={"nextBook": True}, headers={"X-SignalBox": "1"})
        # The screen goes off: the next one starts right away, because a locked phone stops the countdown
        page.goto(base + "/#/book/li_1")
        page.locator(".chap").nth(3).click()
        page.locator("#player .poster").click()
        to_end()
        expect(card).to_be_visible(timeout=10000)
        page.evaluate("Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden")
        expect(np.locator("h1")).to_have_text("Dungeon Crawler Carl", timeout=2000)
        check(not errs, f"series: no errors {errs}")
        ctx.close()

        # The same on a phone
        ctx, page, errs = open_as(b, base, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        page.goto(base + "/#/book/li_2")
        expect(page.get_by_role("region", name="More in The Long Shelf")).to_be_visible()
        page.wait_for_timeout(700)
        fits(page, "phone, book page")
        page.screenshot(path=str(OUT / "book-series-phone.png"), full_page=True)
        ctx.close()
        b.close()
finally:
    dev.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
