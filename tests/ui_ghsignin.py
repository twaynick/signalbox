"""Browser check for connecting GitHub: signing in with a short code, and a token as the other way.

Run:  python3 tests/ui_ghsignin.py [out-dir]
"""
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env={**os.environ, "SB_MOCK_SIGNIN": "1"})
try:
    info = json.loads(srv.stdout.readline())
    base = info["base"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for size, name in (({"width": 1440, "height": 1000}, "desktop"), ({"width": 390, "height": 844}, "phone")):
            ctx = browser.new_context(viewport=size, device_scale_factor=2)
            page = ctx.new_page()
            page.set_default_timeout(8000)
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            page.wait_for_timeout(1000)
            page.goto(base + "/#/settings/services?open=github")
            box = page.locator("details.svc", has=page.locator("#tip-github"))
            if not box.evaluate("(e) => e.open"):
                box.locator("summary").first.click()
            expect(box.get_by_role("button", name="Sign in with GitHub")).to_be_visible()
            box.screenshot(path=str(OUT / f"ghsignin-start-{name}.png"))
            box.get_by_text("Use a token instead").click()
            link = box.get_by_role("link", name="Make a token on GitHub").get_attribute("href")
            check("contents=write" in link and "pull_requests=read" in link, "the token link fills in the permissions")
            box.screenshot(path=str(OUT / f"ghsignin-token-{name}.png"))
            box.get_by_text("Use a token instead").click()
            box.get_by_role("button", name="Sign in with GitHub").click()
            expect(box.locator(".gh-code")).to_have_text("WDJB-MJHT")
            expect(box).to_contain_text("Waiting for GitHub")
            box.locator(".gh-code").click()
            expect(page.locator("#toasts")).to_contain_text("Copied WDJB-MJHT")
            box.screenshot(path=str(OUT / f"ghsignin-code-{name}.png"))
            wide = page.evaluate("document.documentElement.scrollWidth - innerWidth")
            check(wide <= 0, f"{name}: nothing sticks out sideways ({wide})")
            if name == "desktop":
                box.get_by_role("button", name="Never mind").click()
                box.get_by_role("button", name="Sign in with GitHub").click()
            to = box.get_by_role("link", name="Open GitHub").get_attribute("href")
            check(to.endswith("/login/device"), "the link goes to GitHub's page for codes")
            urllib.request.urlopen(to.replace("/login/device", "/login/ok")).read()
            expect(box).to_contain_text("Signed in as tanner")
            expect(box.get_by_role("button", name="Disconnect")).to_be_visible()
            if name == "desktop":
                box.get_by_role("button", name="Disconnect").click()
                box.get_by_role("button", name="Click again to disconnect").click()
                expect(box).to_contain_text("GitHub disconnected")
            else:
                page.goto(base + "/#/")
                expect(page.locator("#github")).to_contain_text("homelab")
            check(not errs, f"no script errors {errs}")
            ctx.close()
        browser.close()
finally:
    srv.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
