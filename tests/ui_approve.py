"""Browser check for automatic approval with movies and shows apart, and approving a show without searching.

Run:  python3 tests/ui_approve.py [out-dir]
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


def wide(page):
    """Nothing sticks out sideways"""
    return page.evaluate("document.documentElement.scrollWidth <= innerWidth")


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        expect(page.locator("header .me")).to_be_visible()

        # Per person
        page.goto(base + "/#/settings/people")
        movies = page.get_by_label("Approve Mom's movie requests automatically")
        shows = page.get_by_label("Approve Mom's show requests automatically")
        expect(movies).not_to_be_checked()
        expect(page.get_by_label("Approve Jake's movie requests automatically")).to_be_checked()
        expect(page.get_by_label("Approve Jake's show requests automatically")).to_be_checked()
        movies.click()
        expect(page.locator(".toast").filter(has_text="Mom's movie requests go straight through now")).to_be_visible()
        check(wide(page), "People fits on a phone")
        page.reload()
        expect(movies).to_be_checked()
        expect(shows).not_to_be_checked()
        movies.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / "95-people.png"))
        check(True, "movies on and shows off for one person, still so after a reload")

        # Everyone
        page.goto(base + "/#/settings/requests")
        page.get_by_label("Approve everyone's movie requests automatically").click()
        page.get_by_role("button", name="Save").click()
        expect(page.get_by_text("Saved. New requests use these settings.")).to_be_visible()
        page.reload()
        expect(page.get_by_label("Approve everyone's movie requests automatically")).to_be_checked()
        expect(page.get_by_label("Approve everyone's show requests automatically")).not_to_be_checked()
        check(wide(page), "Approvals fits on a phone")
        page.screenshot(path=str(OUT / "95b-approvals.png"))
        check(True, "the same two switches for everyone")

        # A show waiting for an OK can go to Sonarr without a search
        page.goto(base + "/#/requests")
        row = page.locator(".li").filter(has_text="Only Murders")
        quiet = row.get_by_role("button", name="Approve without searching")
        expect(quiet).to_be_visible()
        expect(page.locator(".li").filter(has_text="Dune: Part Two").get_by_role("button", name="Approve without searching")).to_have_count(0)
        row.scroll_into_view_if_needed()
        check(wide(page), "Requests fits on a phone")
        page.screenshot(path=str(OUT / "95c-requests.png"))
        quiet.click()
        expect(page.locator(".toast").filter(has_text="without searching")).to_be_visible()
        expect(page.locator(".mi").filter(has_text="Only Murders").first).to_contain_text("Not searched yet")
        check(True, "approved without searching, and the list says so")
        check(not errs, f"no page errors {errs}")
        b.close()
finally:
    dev.terminate()
print(f"{len(failures)} failures")
sys.exit(1 if failures else 0)
