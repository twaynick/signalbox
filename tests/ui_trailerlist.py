"""Browser check for the list of every trailer: finding, picking and deleting them.

Run:  python3 tests/ui_trailerlist.py [out-dir]
"""
import json
import os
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
    env = {**os.environ, "SB_MOCK_WRONG_TRAILER": "1", "SB_MOCK_OWN_TRAILER": "1", "SB_MOCK_ART": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "tests" / "dev.js")], stdout=subprocess.PIPE, text=True, cwd=ROOT, env=env)
    info = json.loads(srv.stdout.readline())
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            page = sign_in(b, info["base"], 1280, 860)
            go(page, "#/settings/playback")
            page.get_by_role("link", name="See them all").click()
            rows = page.locator(".trl-row")
            expect(rows).to_have_count(3, timeout=8000)
            bear = rows.filter(has_text="The Bear")
            expect(bear).to_contain_text("You added this one")
            check(fits(page), "nothing sticks out on a computer")
            page.screenshot(path=str(OUT / "trl-list.png"))
            phone = sign_in(b, info["base"], 390, 844)
            go(phone, "#/trailers")
            expect(phone.locator(".trl-row")).to_have_count(3, timeout=8000)
            check(fits(phone), "nothing sticks out on a phone")

            # What's out of sight doesn't get deleted
            page.get_by_label("Select all").check()
            bar = page.locator(".trl-bar")
            expect(bar).to_contain_text("3 selected")
            page.get_by_label("Search trailers").fill("wick")
            expect(rows).to_have_count(1)
            expect(bar).to_contain_text("1 selected")
            page.get_by_label("Search trailers").fill("")
            page.get_by_label("Select Wicked").uncheck()
            expect(bar).to_contain_text("2 selected")
            bar.get_by_role("button", name="Delete 2").click()
            dlg = page.locator("dialog[open]")
            expect(dlg).to_contain_text("Delete 2 trailers?")
            expect(dlg).to_contain_text("can't be undone")
            expect(dlg).to_contain_text("Trailers you added yourself stay")
            check("Wicked" not in dlg.inner_text(), "only the picked ones are named")
            page.screenshot(path=str(OUT / "trl-confirm.png"))
            dlg.get_by_role("button", name="Cancel").click()
            expect(rows).to_have_count(3)
            bar.get_by_role("button", name="Delete 2").click()
            page.locator("dialog[open]").get_by_role("button", name="Delete 2").click()
            expect(page.locator(".card")).to_contain_text("2 titles are getting another trailer", timeout=15000)
            page.screenshot(path=str(OUT / "trl-going.png"))
            expect(page.locator(".trl-work")).to_have_count(0, timeout=20000)
            expect(rows).to_have_count(3)

            phone.reload()
            phone.locator(".trl-row").filter(has_text="Wicked").get_by_role("button", name="Delete").click()
            d2 = phone.locator("dialog[open]")
            expect(d2).to_contain_text("Delete this trailer?")
            d2.get_by_text("Leave it without a trailer").click()
            check(fits(phone), "the question fits a phone")
            phone.screenshot(path=str(OUT / "trl-confirm-phone.png"))
            d2.get_by_role("button", name="Delete", exact=True).click()
            expect(phone.locator(".card")).to_contain_text("Deleted 1 trailer", timeout=10000)
            expect(phone.locator(".trl-row")).to_have_count(2)
            phone.wait_for_timeout(500)
            check(fits(phone), "the list after deleting fits a phone")
            phone.screenshot(path=str(OUT / "trl-phone.png"))
            b.close()
    finally:
        srv.terminate()
    print(f"{len(failures)} failures")
    sys.exit(1 if failures else 0)


main()
