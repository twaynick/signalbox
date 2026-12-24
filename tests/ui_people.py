"""Browser check for removing someone: the question first, what it says, Cancel, and that they're gone afterwards.

Run:  python3 tests/ui_people.py [out-dir]
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, color_scheme="dark")
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        page.locator("#user").wait_for(state="detached")
        page.goto(f"{base}/#/settings/people")
        remove = page.get_by_role("button", name="Remove Mom", exact=True)
        remove.wait_for()
        check(page.get_by_role("button", name="Remove Tanner", exact=True).count() == 0, "you can't remove yourself")
        dlg = page.locator("dialog.sheet.del")

        remove.click()
        text = dlg.inner_text()
        check("Remove Mom?" in text and "watch progress and history, requests" in text, "it says what gets deleted")
        page.screenshot(path=str(OUT / "remove-person.png"))
        dlg.get_by_role("button", name="Cancel").click()
        dlg.wait_for(state="detached")
        check(remove.count() == 1, "Cancel keeps them")

        page.set_viewport_size({"width": 390, "height": 844})
        remove.click()
        check(page.evaluate("document.querySelector('dialog.del').scrollWidth <= innerWidth"), "it fits on a phone")
        page.screenshot(path=str(OUT / "remove-person-phone.png"))
        dlg.get_by_role("button", name="Remove for good").click()
        dlg.wait_for(state="detached")
        page.locator(".toast").filter(has_text="Mom was removed").wait_for()
        remove.wait_for(state="detached")
        check(True, "and then they're gone from the list")
        got = page.evaluate("fetch('/api/requests').then((r) => r.json())")["items"]
        own = [m["who"] for x in got for m in x["members"] if m["source"] == "signalbox"]
        check(own and not {"Mom", "Removed person"} & set(own), "none of the requests they made here are left")
        check(not errors, f"no page errors {errors}")
        browser.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
