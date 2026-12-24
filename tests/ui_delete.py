"""Browser check: deleting picked episode files from a season, a show and an episode's page.

Run:  python3 tests/ui_delete.py [out-dir]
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


# Severance season 2 has four episodes, and 3 and 4 are in one file
proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env={**os.environ, "SB_MOCK_DOUBLE": "1"})
base = json.loads(proc.stdout.readline())["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()

        def sign_in(**args):
            ctx = b.new_context(**args)
            ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            page = ctx.new_page()
            page.errs, page.sent = [], []
            page.on("pageerror", lambda e: page.errs.append(str(e)))
            page.on("request", lambda r: page.sent.append(r.post_data_json) if r.url.endswith("/delete") else None)
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            page.wait_for_selector(".top .me")
            return page

        def open_menu(page, item):
            page.get_by_role("button", name="More actions").click()
            page.get_by_role("menuitem", name=item).click()
            return page.locator("dialog.del")

        # ---------- A phone: looks right, nothing deleted ----------
        ph = sign_in(viewport={"width": 390, "height": 780}, is_mobile=True, has_touch=True)
        ph.goto(base + "/#/show/11/season/2")
        dlg = open_menu(ph, "Delete files…")
        expect(dlg.locator(".del-file")).to_have_count(3)
        dlg.locator(".del-file").nth(1).click()
        bx = dlg.locator("button[type=submit]").bounding_box()
        check(bx["y"] + bx["height"] <= 780, f"phone: the Delete button is on the screen {bx}")
        check(dlg.evaluate("d => d.scrollWidth <= d.clientWidth"), "phone: nothing sticks out sideways")
        ph.screenshot(path=str(OUT / "delete-phone.png"))
        dlg.get_by_role("button", name="Cancel").click()
        check(ph.sent == [], "cancel deletes nothing")
        check(not ph.errs, f"phone: no errors {ph.errs}")

        # ---------- A season ----------
        page = sign_in(viewport={"width": 1180, "height": 820})
        page.goto(base + "/#/show/11/season/2")
        dlg = open_menu(page, "Delete files…")
        go = dlg.locator("button[type=submit]")
        rows = dlg.locator(".del-file")
        expect(rows).to_have_count(3)
        expect(go).to_be_disabled()
        expect(rows.nth(2)).to_contain_text("E3 + E4")
        expect(rows.nth(2)).to_contain_text("2 episodes in one file")
        everything = dlg.get_by_label("Select all of season 2")
        everything.check()
        expect(go).to_have_text("Delete 4 episodes · 3.9 GB")
        rows.nth(0).click()
        check(everything.evaluate("x => x.indeterminate"), "Select all shows a half tick")
        rows.nth(1).click()
        expect(go).to_have_text("Delete 2 episodes · 1.3 GB")
        page.screenshot(path=str(OUT / "delete-season.png"))
        go.click()
        expect(go).to_contain_text("Yes, delete 2 episodes")
        rows.nth(0).click()
        expect(go).to_have_text("Delete 3 episodes · 2.6 GB")
        go.click()
        dlg.get_by_text("Remove the whole show and every file").click()
        check(go.inner_text().lower().startswith("delete"), "choosing something else asks again")
        expect(rows.nth(0)).to_be_hidden()
        dlg.get_by_text("Pick episodes to delete").click()
        rows.nth(0).click()
        go.click()
        check(page.sent == [], "nothing is sent before the second press")
        go.click()
        expect(page.locator(".toast").filter(has_text="Deleted 2 episodes of Severance")).to_be_visible()
        check(page.sent == [{"what": "files", "season": 2, "files": [4003], "unmonitor": True, "confirm": True}], f"only the picked file is sent {page.sent}")
        expect(page.locator(".erow")).to_have_count(2)
        check(page.url.endswith("#/show/11/season/2"), "stays on the season while it has episodes")

        # ---------- An episode's own page ----------
        page.goto(base + "/#/episode/402")
        dlg = open_menu(page, "Delete file…")
        expect(dlg.get_by_text("Delete this episode")).to_be_visible()
        dlg.get_by_label("Stop Sonarr downloading it again by itself").uncheck()
        page.screenshot(path=str(OUT / "delete-episode.png"))
        go = dlg.locator("button[type=submit]")
        go.click()
        go.click()
        expect(page.locator(".toast").filter(has_text="Deleted S2E2 of Severance")).to_be_visible()
        check(page.sent[-1]["files"] == [4002] and page.sent[-1]["unmonitor"] is False, f"just that episode {page.sent[-1]}")
        expect(page.locator(".erow")).to_have_count(1)

        # ---------- The last one, from the show's page ----------
        page.goto(base + "/#/show/11/season/2")
        dlg = open_menu(page, "Delete files…")
        dlg.locator(".del-file").click()
        go = dlg.locator("button[type=submit]")
        go.click()
        go.click()
        expect(page.locator(".toast").filter(has_text="Deleted S2E1 of Severance")).to_be_visible()
        page.wait_for_url("**/#/show/11")
        check(True, "an empty season goes back to the show")

        page.goto(base + "/#/show/10")
        dlg = open_menu(page, "Delete files…")
        expect(dlg.locator(".del-season")).to_have_count(1)
        expect(dlg.locator(".del-file")).to_have_count(3)
        page.screenshot(path=str(OUT / "delete-show.png"))
        check(not page.errs, f"no errors {page.errs}")
        b.close()
finally:
    proc.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
