"""Browser check for podcasts: the page, a podcast, playing an episode from a list, and what plays after it.

Run:  python3 tests/ui_podcasts.py [out-dir]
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
    page.on("response", lambda r: r.status >= 500 and print("     ", r.status, r.request.method, r.url, r.text()))
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    expect(page.locator("header .me")).to_be_visible()
    return ctx, page, errs


def fits(page, what):
    w = page.evaluate("document.scrollingElement.scrollWidth - innerWidth")
    check(w <= 1, f"{what}: no sideways scroll ({w})")


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env={**os.environ, "SB_MEDIA": "1", "SB_PODCASTS": "1"})
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx, page, errs = open_as(b, base, viewport={"width": 1180, "height": 820})
        page.goto(base + "/#/books")
        tabs = page.get_by_role("navigation", name="Books and podcasts")
        expect(tabs).to_be_visible()
        page.screenshot(path=str(OUT / "pod-books-tab.png"))
        tabs.get_by_role("link", name="Podcasts").click()
        expect(page.locator("h1")).to_have_text("Podcasts")
        expect(page.locator(".pgrid .pcard")).to_have_count(2)
        newest = page.locator(".ep-row").first
        rows = page.locator(".ep-row")
        expect(rows).to_have_count(6)
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "pod-page.png"), full_page=True)

        # Play straight from the list; the row follows along, and the small player is the one books have
        row = page.locator(".ep-row", has_text="Two antennas")
        row.get_by_role("button", name="Play Two antennas").click()
        expect(row.get_by_role("button", name="Pause Two antennas")).to_be_visible()
        expect(page.locator("#player .mini .tt")).to_have_text("Two antennas, one roof")
        expect(row.locator(".ep-bar > *")).to_be_visible(timeout=5000)
        check(True, "it plays from the list, and the list shows it")
        row.get_by_role("button", name="Pause Two antennas").click()
        expect(row.get_by_role("button", name=re.compile("(Play|Resume) Two antennas"))).to_be_visible()
        row.get_by_role("link", name=re.compile("Two antennas")).click()
        expect(page.locator("h1")).to_have_text("Two antennas, one roof")
        expect(page.locator(".chap")).to_have_count(2)
        page.locator("#player .poster").click()
        np = page.locator(".np")
        expect(np).to_contain_text("% of the episode")
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "pod-playing.png"))
        np.get_by_role("button", name="Bookmark", exact=True).click()
        np.get_by_role("tab", name="Bookmarks").click()
        expect(np.locator(".np-mark")).to_have_count(1)

        # To the end: the next one that came out starts
        np.get_by_role("tab", name="Chapters").click()
        np.locator(".chap").nth(1).click()
        np.get_by_role("slider").evaluate("(r) => { r.value = r.max - 1.5; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }")
        card = np.locator(".np-next")
        expect(card).to_be_visible(timeout=10000)
        expect(card).to_contain_text("quiet")
        card.get_by_role("button", name="Play now").click()
        expect(np.locator("h1")).to_contain_text("quiet")
        check(True, "the next episode plays after it")
        page.wait_for_timeout(1500)
        with page.expect_response("**/api/progress"):
            np.get_by_role("button", name="Pause", exact=True).click()

        # The podcast's own page
        page.goto(base + "/#/podcast/pod_1")
        expect(page.locator("h1")).to_have_text("Signal Path")
        expect(page.locator(".ep-row")).to_have_count(3)
        expect(page.locator(".ep-row.done")).to_have_count(1)
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "pod-show.png"), full_page=True)
        page.get_by_label("Which episodes").select_option("left")
        expect(page.locator(".ep-row")).to_have_count(2)
        page.get_by_label("Order").select_option("old")
        expect(page.locator(".ep-row").first).to_contain_text("Why we started")
        page.get_by_role("button", name="Mark as finished: Why we started").click()
        expect(page.get_by_role("button", name="Mark as not finished: Why we started")).to_be_visible()
        page.get_by_label("Which episodes").select_option("all")
        page.get_by_label("Search episodes").fill("antennas")
        expect(page.locator(".ep-row")).to_have_count(1)
        page.locator(".ep-row .grow").click()
        expect(page.locator(".btn.primary.big")).to_have_text("▶ Play again")
        page.get_by_role("link", name="← Signal Path").click()
        expect(page.locator("h1")).to_have_text("Signal Path")

        page.goto(base + "/#/podcast/pod_2")
        expect(page.locator(".btn.primary.big")).to_have_text("▶ Play the first one")
        expect(page.locator(".ep-row .ep-t")).to_have_text(["Part 1", "Part 2", "Part 10"])
        check(True, "a story in parts starts at the first one")

        page.goto(base + "/#/search?q=part")
        expect(page.get_by_role("region", name="Podcast episodes").locator(".ep-row")).to_have_count(3)
        page.goto(base + "/#/")
        expect(page.locator("#books")).to_contain_text("quiet", timeout=10000)
        check(True, "it's in Continue listening on the dashboard")
        check(not errs, f"no errors {errs}")
        ctx.close()

        # The same on a phone
        ctx, page, errs = open_as(b, base, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        for path, name in [("podcasts", "page"), ("podcast/pod_1", "show"), ("book/pod_1.ep_3", "episode")]:
            page.goto(f"{base}/#/{path}")
            expect(page.locator(".ep-row, .overview").first).to_be_visible()
            page.wait_for_timeout(700)
            fits(page, f"phone, {name}")
            page.screenshot(path=str(OUT / f"pod-phone-{name}.png"), full_page=True)
        check(page.locator("script").count() == page.evaluate("document.scripts.length") and "alert" not in page.locator(".overview").inner_text(), "show notes are only words")
        check(not errs, f"phone: no errors {errs}")
        ctx.close()

        # A TV: podcasts come after the books, and an episode opens and plays the way a book does
        H = {"X-SignalBox": "1"}
        web, page, errs = open_as(b, base, viewport={"width": 1180, "height": 820})
        tvc = b.new_context(viewport={"width": 1920, "height": 1080})
        start = tvc.request.post(f"{base}/api/tv/pair/start", data={"deviceName": "Den TV"}, headers=H).json()
        web.request.post(f"{base}/api/tvs/link", data={"code": start["code"]}, headers=H)
        web.request.post(f"{base}/api/me/avatar", data={"avatar": "fox"}, headers=H)
        got = tvc.request.post(f"{base}/api/tv/pair/poll", data={"pairId": start["pairId"], "poll": start["poll"]}, headers=H).json()
        tvc.request.post(f"{base}/api/tv/welcome", data={}, headers={**H, "Authorization": f"Bearer {got['token']}"})
        tvc.add_init_script(f"localStorage.setItem('sbtv', {json.dumps(json.dumps(got))}); try {{ sessionStorage.setItem('sb.drawn', '1') }} catch (e) {{}}")
        tvc.route("https://image.tmdb.org/**", lambda r: r.abort())
        t = tvc.new_page()
        errs = []
        t.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
        t.goto(base + "/tv/")
        t.locator(".rail .ri[data-id=books]").evaluate("(e) => e.click()")
        expect(t.locator(".allbooks h2")).to_have_text(["Audiobooks", "Podcasts"], timeout=15000)
        t.wait_for_timeout(500)
        t.screenshot(path=str(OUT / "pod-tv-books.png"))
        t.locator(".allbooks .card", has_text="Two antennas").evaluate("(e) => e.click()")
        expect(t.locator(".screen.book h1")).to_have_text("Two antennas, one roof")
        expect(t.locator(".screen.book .kicker")).to_have_text(re.compile("Signal Path", re.I))
        t.keyboard.press("Enter")
        expect(t.locator(".screen.book .actions")).to_contain_text("Pause")
        expect(t.locator(".screen.book .chname")).to_contain_text("left in the episode")
        t.wait_for_timeout(2500)
        t.screenshot(path=str(OUT / "pod-tv-episode.png"))
        check(not errs, f"tv: no errors {errs}")
        tvc.close()
        web.close()
        b.close()
finally:
    dev.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
