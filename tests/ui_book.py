"""Browser check for the audiobook player: the page for the book that's playing, its chapter bar, and the small player.

Run:  python3 tests/ui_book.py [out-dir]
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


def secs(t):
    out = 0
    for x in re.sub(r"[^\d:]", "", t).split(":"):
        out = out * 60 + int(x)
    return out


def fits(page, what):
    w = page.evaluate("document.scrollingElement.scrollWidth - innerWidth")
    check(w <= 1, f"{what}: no sideways scroll ({w})")


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env={**os.environ, "SB_MEDIA": "1"})
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx, page, errs = open_as(b, base, viewport={"width": 1180, "height": 820})
        page.goto(base + "/#/playing")
        expect(page.get_by_role("heading", name="Books")).to_be_visible()
        check(True, "nothing playing: the page sends you to Books")

        # The small player: a bar for the chapter, and what's left of the book
        page.goto(base + "/#/book/li_1")
        page.locator(".btn.primary.big").click()
        mini = page.locator("#player .mini")
        expect(mini).to_be_visible()
        page.locator(".chap").nth(2).click()  # chapter 3 runs from 0:30 to 0:45
        expect(mini.locator(".ch")).to_have_text("Chapter 3")
        page.wait_for_timeout(1500)
        now = secs(mini.locator(".vtime").first.inner_text())
        left = secs(mini.locator(".vtime").last.inner_text())
        check(now < 8 and 12 <= now + left <= 16, f"the bar covers the chapter ({now} in, {left} left)")
        expect(mini.locator(".whole")).to_contain_text("left")
        page.screenshot(path=str(OUT / "book-mini.png"))

        # The cover opens the whole page
        mini.locator(".poster").click()
        np = page.locator(".np")
        expect(np).to_be_visible()
        expect(page.locator("#player")).to_be_hidden()
        expect(np.get_by_role("heading", name="Project Hail Mary")).to_be_visible()
        expect(np.locator(".np-ch")).to_have_text("Chapter 3")
        expect(np.locator(".chap.on")).to_contain_text("Chapter 3")
        page.screenshot(path=str(OUT / "book-page.png"))
        fits(page, "tablet")
        btn = lambda name: np.get_by_role("button", name=name, exact=True)
        btn("Pause").click()
        expect(btn("Play")).to_be_visible()

        # Dragging the bar stays inside the chapter
        bar = np.get_by_role("slider")
        check(bar.get_attribute("aria-label") == "Position in chapter" and bar.get_attribute("max") == "15", "the slider is the chapter")
        bar.fill("10")
        expect(np.locator(".np-times .vtime").first).to_have_text("0:10")
        expect(np.locator(".np-ch")).to_have_text("Chapter 3")
        btn("Next chapter").click()
        expect(np.locator(".np-ch")).to_have_text("Chapter 4")
        check(btn("Next chapter").is_disabled(), "no next chapter after the last")
        btn("Previous chapter").click()
        expect(np.locator(".np-ch")).to_have_text("Chapter 3")
        btn("Previous chapter").click()  # into the other file
        expect(np.locator(".np-ch")).to_have_text("Chapter 2")
        page.wait_for_timeout(600)
        check(btn("Play").is_visible(), "skipping while paused stays paused")

        # Speed and skip are remembered
        np.get_by_label("Speed").select_option("1.5")
        expect(np.locator(".np-whole")).to_contain_text("at 1.5×")
        np.get_by_label("Skip buttons").select_option("10")
        btn("Forward 10 seconds").click()
        expect(np.locator(".np-times .vtime").first).to_have_text("0:10")

        # Playing on into the next file keeps the speed; the sleep timer stops at the end of the chapter
        np.get_by_label("Sleep timer").select_option("chapter")
        btn("Play").click()
        expect(btn("Pause")).to_be_visible()
        expect(btn("Play")).to_be_visible(timeout=15000)
        page.wait_for_timeout(500)
        at = np.locator(".np-ch").inner_text() + " " + np.locator(".np-times .vtime").first.inner_text()
        check(at in ("Chapter 2 0:14", "Chapter 2 0:15", "Chapter 3 0:00"), f"stopped at the end of the chapter ({at})")
        check(np.get_by_label("Sleep timer").input_value() == "", "the timer is off again")
        np.get_by_label("Sleep timer").select_option("30")
        expect(np.locator(".np-opts")).to_contain_text(re.compile("Sleep in (30|29) min"))
        btn("Sleep 15 minutes later").click()
        expect(np.locator(".np-opts")).to_contain_text(re.compile("Sleep in (45|44) min"))
        btn("Play").click()
        page.wait_for_timeout(1500)
        rate = page.evaluate("1") and np.locator(".np-whole").inner_text()
        check("1.5×" in rate, "the speed is still 1.5× in the second file")

        # Bookmarks
        btn("Bookmark").click()
        np.get_by_role("tab", name="Bookmarks").click()
        expect(np.locator(".np-mark")).to_have_count(1)
        np.locator(".np-mark").get_by_role("button", name=re.compile("^Rename")).click()
        page.get_by_label("Bookmark name").fill("The good part")
        page.keyboard.press("Enter")
        expect(np.locator(".np-mark .chap")).to_contain_text("The good part")
        page.screenshot(path=str(OUT / "book-bookmarks.png"))
        np.locator(".np-mark").get_by_role("button", name="Delete The good part").click()
        expect(np).to_contain_text("No bookmarks in this book yet")

        # Back to where you were, with the book still playing in the small player
        btn("Back").click()
        expect(page.locator("#player .mini")).to_be_visible()
        expect(page.get_by_role("heading", name="Chapters")).to_be_visible()
        page.get_by_role("button", name="Open player").click()
        expect(np).to_be_visible()
        check(not errs, f"tablet: no errors {errs}")
        ctx.close()

        # A phone, and a book without chapters
        ctx, page, errs = open_as(b, base, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        page.goto(base + "/#/book/li_1")
        page.locator(".btn.primary.big").tap()
        page.locator("#player .poster").tap()
        expect(page.locator(".np")).to_be_visible()
        page.wait_for_timeout(700)
        fits(page, "phone")
        box = page.locator(".np-ctl").bounding_box()
        bar_top = page.locator(".tabbar").bounding_box()["y"]
        check(box["y"] + box["height"] < bar_top, f"phone: the buttons are on the first screen ({box['y'] + box['height']:.0f} < {bar_top:.0f})")
        page.screenshot(path=str(OUT / "book-page-phone.png"))
        page.goto(base + "/#/book/li_3")
        page.locator(".btn.primary.big").tap()
        expect(page.locator("#player .seekw input")).to_have_attribute("aria-label", "Position in book")
        page.locator("#player .poster").tap()
        expect(page.locator(".np").get_by_role("tab", name="Chapters")).to_have_count(0)
        check(page.locator(".np").get_by_role("slider").get_attribute("max") == "60", "no chapters: the bar is the whole book")
        check(not errs, f"phone: no errors {errs}")
        ctx.close()

        # Settings → People: whose books they are
        ctx, page, errs = open_as(b, base, viewport={"width": 1180, "height": 820})
        page.goto(base + "/#/settings/people")
        page.locator('details.fold > summary').first.click()
        pick = page.get_by_label(re.compile("Tanner's Audiobookshelf")).first
        expect(pick).to_be_visible()
        expect(pick.locator("option").first).to_have_text("Automatic (root)")
        pick.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / "book-people.png"))
        ctx.close()
        b.close()
finally:
    dev.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
