"""Browser check for stuck imports, Radarr's and Sonarr's own warnings, and problems reported in Seerr.

Run:  python3 tests/ui_imports.py [out-dir] [computer|phone]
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


def inside(page, what):
    wide = page.evaluate("""() => { const d = document.querySelector('dialog[open]') || document.documentElement;
        return [document.documentElement.scrollWidth - innerWidth, d.scrollWidth - d.clientWidth]; }""")
    check(max(wide) <= 1, f"{what}: nothing sticks out sideways ({wide})")


for name, size in (("computer", (1280, 900)), ("phone", (390, 844))):
    if len(sys.argv) > 2 and sys.argv[2] != name:
        continue
    srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env={**os.environ, "SB_MOCK_STUCK": "1"})
    try:
        base = json.loads(srv.stdout.readline())["base"]
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_context(viewport={"width": size[0], "height": size[1]}).new_page()
            page.set_default_timeout(15000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            page.wait_for_selector(".bell")

            def shot(what):
                page.wait_for_timeout(500)
                page.screenshot(path=str(OUT / f"{what}-{name}.png"))

            # The bell leads to the one that's stuck
            page.wait_for_selector(".bell .count:not([hidden])", timeout=20000)
            page.click(".bell")
            page.wait_for_selector(".alert-row")
            text = page.inner_text(".alert-list")
            check("Sonarr says something's wrong" in text and "Missing root folder" in text, f"{name}: Sonarr's own error is under the bell")
            check("Reported: The Bear" in text and "New update" not in text, f"{name}: a report is there, a new version isn't")
            page.locator(".alert-row", has_text="Conclave.2024.PROPER").click()
            page.wait_for_selector("dialog.fix-sheet .fix-file")
            check("matched to movie by ID" in page.inner_text(".fix-why"), f"{name}: the sheet says what's wrong")
            ticks = page.locator(".fix-file > input")
            check(ticks.nth(0).is_checked() and not ticks.nth(1).is_checked(), f"{name}: the movie is ticked, the sample isn't")
            check("Goes in as Conclave (2024)" in page.locator(".fix-file").nth(0).inner_text(), f"{name}: and it says what it will be")
            inside(page, f"{name}, the sheet")
            shot("fix-movie")
            page.get_by_role("button", name="Import", exact=True).click()
            page.wait_for_selector("text=Radarr is importing")
            page.wait_for_selector(".toast >> text=Imported")
            page.wait_for_selector("dialog.fix-sheet", state="detached")
            page.locator(".pp-row", has_text="Conclave.2024.PROPER").wait_for(state="detached")
            check(True, f"{name}: imported, and off the list")
            check(page.url.endswith("#/downloads"), f"{name}: a reload doesn't open it again")

            # One Radarr can't place
            row = page.locator(".pp-card .pp-row", has_text="wckd")
            inside(page, f"{name}, Downloads")
            shot("downloads")
            row.get_by_role("button", name="Fix").click()
            page.get_by_role("button", name="Pick the movie for wckd.mkv").click()
            check(page.get_by_role("button", name="Import", exact=True).is_disabled(), f"{name}: nothing to import yet")
            page.fill(".fix-pick input", "wick")
            page.locator(".fix-hit", has_text="Wicked").click()
            page.wait_for_selector("text=Goes in as Wicked (2024)")
            t = page.inner_text(".fix-file")
            check("Not an upgrade" in t and "takes its place" in t, f"{name}: Radarr's objection and the swap are shown")
            shot("fix-pick")
            page.keyboard.press("Escape")

            # Episodes
            page.locator(".pp-card .pp-row", has_text="The.Bear.S04").get_by_role("button", name="Fix").click()
            page.get_by_role("button", name="Pick the episode for bear.special.mkv").click()
            page.wait_for_selector(".fix-ep")
            page.locator(".fix-ep", has_text="Sophie").click()
            inside(page, f"{name}, picking an episode")
            page.locator(".fix-ep", has_text="Sophie").scroll_into_view_if_needed()
            shot("fix-episodes")
            page.get_by_role("button", name="Use this one").click()
            page.wait_for_selector("text=Goes in as The Bear · S4 E6 · Sophie")
            page.get_by_role("button", name="Import 2 files").click()
            page.wait_for_selector(".toast >> text=Imported 2 files")

            # Nothing in it: look for another
            page.locator(".pp-card .pp-row", has_text="Nothing.Inside").get_by_role("button", name="Fix").click()
            page.wait_for_selector("text=No video files in it")
            shot("fix-empty")
            page.locator(".fix-drop").get_by_role("button", name="Remove").click()
            page.wait_for_selector(".toast >> text=looking for another one")

            # Their warnings
            card = page.locator(".arr-health")
            check("Missing root folder" in card.inner_text() and "TorrentPlace" in card.inner_text(), f"{name}: the warnings are on Downloads")
            card.scroll_into_view_if_needed()
            shot("warnings")
            card.get_by_role("button", name="Check again").click()
            card.locator("text=TorrentPlace").wait_for(state="detached")
            check("Missing root folder" in card.inner_text(), f"{name}: the one that isn't fixed stays")

            # Reported problems
            page.goto(f"{base}/#/requests")
            page.wait_for_selector(".probs .prob")
            page.locator(".probs").scroll_into_view_if_needed()
            inside(page, f"{name}, Requests")
            shot("problems")
            page.locator(".prob", has_text="Nosferatu").click()
            page.wait_for_selector(".prob-msg")
            check(page.locator(".prob-msg").count() == 2, f"{name}: the whole conversation")
            page.fill(".prob-sheet textarea", "Got a new copy, try it again.")
            page.wait_for_selector("text=Send and mark as fixed")
            inside(page, f"{name}, a report")
            shot("problem")
            page.get_by_role("button", name="Send", exact=True).click()
            page.locator(".prob-msg").nth(2).wait_for()
            page.get_by_role("button", name="Mark as fixed").click()
            page.locator(".prob", has_text="Nosferatu").wait_for(state="detached")
            page.locator(".probs .seg button", has_text="Fixed").click()
            page.wait_for_selector(".prob >> text=Nosferatu")
            check(True, f"{name}: answered, fixed, and under Fixed")
            page.goto(f"{base}/#/requests?problem=12")
            page.wait_for_selector(".prob-msg >> text=ten seconds late")
            page.locator(".prob-sheet a", has_text="Open season 4").click()
            page.wait_for_url("**/#/show/10/season/4")
            check(page.locator("dialog[open]").count() == 0, f"{name}: a report leads to the season")
            check(not errors, f"{name}: no errors ({errors[:2]})")
            browser.close()
    finally:
        srv.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
