"""Browser check: going back puts a page where you left it, finding a service, folded settings, and the Library's toolbar.

Run:  python3 tests/ui_polish.py [out-dir]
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


def start(*args):
    p = subprocess.Popen(["node", "tests/dev.js", *args], cwd=ROOT, stdout=subprocess.PIPE, text=True)
    return p, json.loads(p.stdout.readline())


def sign_in(b, base, **ctx_args):
    ctx = b.new_context(**ctx_args)
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    page.wait_for_selector(".top .me")
    return page, errs


proc, info = start()
base = info["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, args in [("computer", {"viewport": {"width": 1440, "height": 700}}), ("phone", {"viewport": {"width": 390, "height": 700}, "is_mobile": True, "has_touch": True})]:
            page, errs = sign_in(b, base, **args)
            y = lambda: round(page.evaluate("scrollY"))
            hash_ = lambda h: page.evaluate("(h) => { location.hash = h; }", h)

            # ---------- Back and forward ----------
            page.goto(base + "/#/library")
            page.wait_for_selector(".pgrid .linky, .pgrid a")
            page.get_by_label("Filter by title").fill("a")
            page.wait_for_timeout(900)
            n = page.locator(".pgrid > *").count()
            page.evaluate("scrollTo(0, 260)")
            page.wait_for_timeout(200)
            was = y()
            check(was > 100, f"{name}: the Library is long enough to scroll ({was})")
            hash_("#/movie/2")
            page.wait_for_selector("h1:has-text('Paddington')")
            check(y() == 0, f"{name}: a page you open starts at the top")
            page.go_back()
            expect(page.get_by_label("Filter by title")).to_have_value("a")
            page.wait_for_function("(w) => Math.abs(scrollY - w) < 3", arg=was, timeout=6000)
            check(page.locator(".pgrid > *").count() == n, f"{name}: Back is at the same place, with the same filter and posters")
            hash_("#/movie/2")
            page.wait_for_selector("h1:has-text('Paddington')")
            hash_("#/library")
            page.wait_for_selector(".pgrid a")
            check(y() == 0 and page.get_by_label("Filter by title").input_value() == "", f"{name}: opening the Library from the menu starts fresh")

            # ---------- The Library's toolbar ----------
            page.wait_for_timeout(300)
            rows = page.evaluate("[...new Set([...document.querySelectorAll('.lib-tools > *')].filter((e) => e.offsetHeight).map((e) => Math.round((e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2 / 8)))].length")
            check(rows <= (2 if name == "computer" else 3), f"{name}: the Library's buttons take {rows} lines")
            page.get_by_role("button", name="Playlists", exact=True).click()
            expect(page.locator(".pgrid > p.muted")).to_contain_text("You don't have a playlist yet")
            box = page.locator(".pgrid > p.muted").bounding_box()
            check(box["width"] > 250, f"{name}: the empty note isn't squeezed into one poster's width ({round(box['width'])})")
            expect(page.get_by_role("heading", name="Continue watching")).to_be_hidden()

            # ---------- Finding a service ----------
            page.goto(base + "/#/settings/services")
            find = page.get_by_label("Find a service")
            find.fill("ad guard")
            shown = lambda: [x for x in page.locator("details.svc:visible .svc-name b").all_text_contents()]
            check(shown() == ["AdGuard Home"], f"{name}: words find a service {shown()}")
            find.fill("torrent")
            check("qBittorrent" in shown() and "Transmission" in shown() and "Radarr" not in shown(), f"{name}: so does what it's for")
            find.fill("zzz")
            expect(page.get_by_text("No service matches")).to_be_visible()
            find.fill("")
            page.get_by_role("button", name="Not connected").click()
            check(page.locator("details.svc:visible").count() == 0, f"{name}: Not connected leaves out the connected ones")
            page.screenshot(path=str(OUT / f"90-services-{name}.png"))
            page.goto(base + "/#/settings/services?open=ntfy")
            expect(page.locator("details.svc[open]")).to_be_in_viewport()

            # ---------- Account ----------
            page.goto(base + "/#/account?go=notifications")
            expect(page.locator("#my-push")).to_be_in_viewport()
            expect(page.locator("#bar-in")).to_be_hidden()
            page.locator("#bar-card > summary").click()
            expect(page.locator("#bar-in")).to_be_visible()

            # ---------- One line about subtitles ----------
            page.goto(base + "/#/movie/2")
            expect(page.locator(".subs-chips .chip.ok")).to_have_text("Subtitles: English, English (forced)")
            expect(page.locator(".file-subs")).to_have_count(0)
            check(not errs, f"{name}: no errors {errs}")
            page.context.close()

        b.close()
finally:
    proc.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
