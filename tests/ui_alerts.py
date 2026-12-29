"""Browser check for problems inside services under the bell, and Try again on a request Seerr couldn't send on.

Run:  python3 tests/ui_alerts.py [out-dir]
"""
import json
import os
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


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env={**os.environ, "SB_MOCK_TROUBLE": "1"})
try:
    info = json.loads(srv.stdout.readline())
    base = info["base"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, size in (("computer", (1280, 900)), ("phone", (428, 926))):
            page = browser.new_context(viewport={"width": size[0], "height": size[1]}).new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            page.wait_for_selector(".bell")
            page.wait_for_selector(".bell.bad", timeout=20000)
            page.click(".bell")
            page.wait_for_selector(".alert-row")
            text = page.inner_text(".alert-list")
            check("The VPN isn't connected" in text and "Gluetun says it's stopped." in text, f"{name}: the stopped VPN is under the bell")
            check("NAS is down" in text and "Uptime Kuma can't reach it." in text, f"{name}: so is a monitor that's down")
            page.wait_for_timeout(400)
            page.screenshot(path=str(OUT / f"alerts-{name}.png"))
            page.keyboard.press("Escape")
            page.wait_for_selector(".ts-grid", state="attached", timeout=20000)
            note = page.evaluate("document.querySelector('.ts-grid').previousElementSibling.textContent")
            check("1 key expired" in note and "1 key expiring soon" in note, f"{name}: the Tailnet card counts them apart ({note})")
            if name == "phone":
                page.goto(f"{base}/#/requests")
                row = page.locator("article.mi", has_text="The Lost Reel")
                row.wait_for()
                check("Needs the admin" in row.inner_text() or "NEEDS THE ADMIN" in row.inner_text(), "the failed request says so")
                row.scroll_into_view_if_needed()
                page.wait_for_timeout(300)
                page.screenshot(path=str(OUT / "try-again.png"))
                check(page.locator("article.mi button", has_text="Try again").count() == 1, "only that one can be tried again")
                row.locator("button", has_text="Try again").click()
                page.wait_for_selector(".toast")
                check("Trying The Lost Reel again" in page.inner_text(".toast"), "it says it's trying")
                page.locator("article.mi button", has_text="Try").wait_for(state="detached", timeout=15000)
                check(True, "and the button is gone")
            check(not errors, f"{name}: no errors ({errors[:2]})")
        browser.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
