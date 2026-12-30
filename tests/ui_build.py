"""Browser check for the window of one GitHub build, while it runs.

Run:  python3 tests/ui_build.py [out-dir]
"""
import json
import subprocess
import sys
import time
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


def ago(s):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - s))


def job(i, name, status, how=None, start=None, end=None, steps=()):
    return {"id": i, "name": name, "status": status, "conclusion": how, "started_at": start, "completed_at": end, "html_url": "", "steps": list(steps)}


def hub(info, **state):
    r = urllib.request.Request(f"{info['hub']}/login/state", data=json.dumps(state).encode(), method="POST")
    return json.load(urllib.request.urlopen(r))


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    info = json.loads(srv.stdout.readline())
    base = info["base"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for size, name in (({"width": 1440, "height": 1000}, "desktop"), ({"width": 390, "height": 844}, "phone")):
            ctx = browser.new_context(viewport=size, device_scale_factor=2 if name == "phone" else 1)
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1'); localStorage.setItem('sb.openCards', '[\"github\"]') } catch (e) {}")
            page = ctx.new_page()
            page.set_default_timeout(8000)
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            passed = {"status": "completed", "conclusion": "success", "started_at": ago(190), "completed_at": ago(69)}
            test = job(400, "test", "completed", "success", ago(190), ago(69), [{"name": "Run npm test", **passed}])
            step = lambda n, st: {"name": n, "status": st, "conclusion": "success" if st == "completed" else None, "started_at": ago(65), "completed_at": ago(60)}
            # GitHub's own word for the build is "queued" here, though a job is running
            hub(info, live={"status": "queued"}, stopped=[], jobs=[test, job(401, "image", "in_progress", None, ago(65), None, [step("Set up job", "completed"), step("Build and push", "in_progress"), step("Clean up", "queued")]), job(402, "roku", "queued")])
            card = page.locator("#github")
            card.locator(".gh-open", has_text="signalbox").click()
            dlg = page.locator("dialog.gh-sheet").first
            row = dlg.locator(".gh-bopen", has_text="v0.121.0")
            expect(row).to_contain_text("Running · 1 of 3 jobs done", timeout=25000)
            page.wait_for_timeout(300)
            dlg.screenshot(path=str(OUT / f"builds-{name}.png"))
            row.click()
            b = page.get_by_role("dialog", name="Build v0.121.0")
            expect(b.locator(".gh-now")).to_contain_text("Running · 1 of 3 jobs done")
            jobs = b.locator(".gh-job")
            expect(jobs.nth(0)).to_contain_text("Passed in 2m 1s")
            expect(jobs.nth(1)).to_contain_text("Build and push")
            expect(jobs.nth(2)).to_contain_text("Waiting to start")
            was = jobs.nth(1).locator(".meta").first.text_content()
            page.wait_for_timeout(2200)
            check(jobs.nth(1).locator(".meta").first.text_content() != was, "the time of a running job counts along")
            jobs.nth(1).locator(".gh-bopen").click()
            expect(jobs.nth(1)).to_contain_text("Clean up")
            check(b.evaluate("(e) => e.scrollWidth <= e.clientWidth"), "it fits the window")
            b.screenshot(path=str(OUT / f"build-running-{name}.png"))
            # It fails while the window is open: the job opens by itself, with the end of its log
            hub(info, live={"status": "completed", "conclusion": "failure"}, jobs=[test, {**job(201, "image", "completed", "failure", ago(65), ago(5), [step("Set up job", "completed")]), "id": 201}, job(402, "roku", "completed", "skipped")])
            expect(b.locator(".gh-now")).to_contain_text("Failed", timeout=15000)
            expect(b.locator(".gh-log")).to_contain_text("exit code 1")
            expect(b.get_by_role("button", name="Run failed jobs again")).to_be_visible()
            check(b.get_by_role("button", name="Cancel build").count() == 0, "a build that's done can't be canceled")
            b.evaluate("(e) => { e.scrollTop = 0; }")
            page.wait_for_timeout(300)
            b.screenshot(path=str(OUT / f"build-failed-{name}.png"))
            check(b.locator(".gh-log b").count() == 0, "the log is shown as text")
            b.get_by_role("button", name="Done").click()
            expect(row).to_contain_text("Failed")
            # Canceling one
            hub(info, live={"status": "in_progress"}, jobs=[job(400, "test", "in_progress", None, ago(20))])
            expect(row).to_contain_text("Running", timeout=25000)
            check(True, "the list keeps itself up to date")
            row.click()
            b.get_by_role("button", name="Cancel build").click()
            b.get_by_role("button", name="Stop this build?").click()
            expect(b.locator(".gh-now")).to_contain_text("Cancelled")
            check(hub(info)["stopped"] == [4], "GitHub was asked to stop it")
            b.screenshot(path=str(OUT / f"build-cancelled-{name}.png"))
            b.get_by_role("button", name="Done").click()
            dlg.get_by_role("button", name="Done", exact=True).click()
            card.get_by_role("button", name="Build stopped").click()
            expect(b.locator(".gh-now")).to_contain_text("Cancelled")
            b.get_by_role("button", name="Done").click()
            check(not errs, f"{name}: no errors {errs}")
            hub(info, live=None)
            ctx.close()
        browser.close()
finally:
    srv.terminate()
print(f"{len(failures)} failures")
sys.exit(1 if failures else 0)
