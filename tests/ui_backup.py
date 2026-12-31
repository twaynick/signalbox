"""Browser check for backup and restore: making one, restoring it in Settings, and on a new server's first page.

Runs SignalBox as its own process (not tests/dev.js), because a restore starts it over.
Run:  python3 tests/ui_backup.py [out-dir]
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
PASS = "correct-horse-battery"
failures = []
procs = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def server():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    d = tempfile.mkdtemp(prefix="sb-ui-bak-")
    env = {**os.environ, "SB_CONFIG_DIR": d, "PORT": str(port), "SB_UPDATE_URL": "off", "SB_LOGOS": "off"}
    procs.append(subprocess.Popen(["node", "src/server.js"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
    base = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            urllib.request.urlopen(f"{base}/healthz")
            break
        except OSError:
            time.sleep(0.1)
    return base, json.loads((Path(d) / "signalbox.json").read_text())["setupCode"]


def fits(page):
    return page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


def people(page):
    return page.evaluate("fetch('/api/people').then((r) => r.json()).then((d) => JSON.stringify(d))")


def add(page, name):
    page.evaluate("""(n) => fetch('/api/people', { method: 'POST', headers: { 'X-SignalBox': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: n, password: n + '-password-1', displayName: n }) })""", name)


def sign_in(page, user, pw):
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()


try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        errs = []
        base, code = server()
        ctx = b.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(base)
        page.fill("#code", code)
        page.fill("#user", "tanner")
        page.fill("#pw", PASS)
        page.fill("#pw2", PASS)
        page.get_by_role("button", name="Create admin account").click()
        page.get_by_role("button", name="Continue").click()
        page.wait_for_url("**/#/settings/services**")
        add(page, "mom")

        page.goto(f"{base}/#/settings/backup")
        expect(page.locator("#backup-make")).to_contain_text("None made yet")
        page.fill("#make-pw", "nope")
        page.get_by_role("button", name="Download backup").click()
        expect(page.locator("#backup-make .msg.err")).to_contain_text("isn't right")
        page.fill("#make-pw", PASS)
        with page.expect_download() as dl:
            page.get_by_role("button", name="Download backup").click()
        bak = OUT / dl.value.suggested_filename
        dl.value.save_as(bak)
        check(bak.suffix == ".sbbackup" and bak.stat().st_size > 300, "the backup downloads")
        expect(page.locator("#backup-make")).to_contain_text("Last one just now")
        page.screenshot(path=OUT / "backup-page.png")

        add(page, "later")
        page.get_by_role("button", name="Restore a backup").click()
        page.get_by_role("button", name="Next").click()
        expect(page.locator("#backup-restore .msg.err")).to_contain_text("Pick a backup file")
        junk = OUT / "junk.txt"
        junk.write_text("not a backup")
        page.set_input_files("#bak-file", junk)
        check(page.locator("#bak-pw").is_hidden(), "no password asked for a file that has none")
        page.get_by_role("button", name="Next").click()
        expect(page.locator("#backup-restore .msg.err")).to_contain_text("isn't a SignalBox backup")
        junk.unlink()
        page.set_input_files("#bak-file", bak)
        expect(page.locator("#backup-restore")).to_contain_text("The SignalBox password tanner had")
        page.fill("#bak-pw", "wrong")
        page.get_by_role("button", name="Next").click()
        expect(page.locator("#backup-restore .msg.err")).to_contain_text("doesn't open")
        page.fill("#bak-pw", PASS)
        page.get_by_role("button", name="Next").click()
        row = page.locator(".bak-table tbody tr").first
        expect(row).to_have_text("People32")
        check("later" in people(page), "nothing changed yet")
        page.screenshot(path=OUT / "restore-check.png")
        page.set_viewport_size({"width": 390, "height": 844})
        check(fits(page), "the restore step fits a phone")
        page.screenshot(path=OUT / "restore-phone.png")
        page.set_viewport_size({"width": 1280, "height": 900})
        page.fill("#bak-me", "nope")
        page.get_by_role("button", name="Replace everything").click()
        expect(page.locator("#backup-restore .msg.err")).to_contain_text("isn't right")
        page.fill("#bak-me", PASS)
        page.get_by_role("button", name="Replace everything").click()
        expect(page.locator(".gate")).to_contain_text("Your backup is restored. Sign in", timeout=30000)
        sign_in(page, "tanner", PASS)
        expect(page.locator(".gate")).to_have_count(0)
        who = people(page)
        check("mom" in who and "later" not in who, "the people from the backup are back")

        # A new server, on a phone
        base2, code2 = server()
        ph = b.new_context(viewport={"width": 390, "height": 844}).new_page()
        ph.on("pageerror", lambda e: errs.append(str(e)))
        ph.goto(base2)
        ph.get_by_role("button", name="Restore from a backup instead").click()
        ph.get_by_role("button", name="Cancel").click()
        expect(ph.get_by_role("button", name="Create admin account")).to_be_visible()
        ph.get_by_role("button", name="Restore from a backup instead").click()
        ph.set_input_files("#bak-file", bak)
        ph.fill("#bak-pw", PASS)
        ph.fill("#code", "1234 5678" if code2 != "12345678" else "8765 4321")
        ph.get_by_role("button", name="Next").click()
        expect(ph.locator(".msg.err")).to_contain_text("setup code")
        ph.fill("#code", code2)
        check(fits(ph), "the first page's restore fits a phone")
        ph.screenshot(path=OUT / "restore-new-server.png", full_page=True)
        ph.get_by_role("button", name="Next").click()
        expect(ph.locator(".bak-table tbody tr").first).to_have_text("People2")
        ph.screenshot(path=OUT / "restore-new-server-check.png", full_page=True)
        ph.get_by_role("button", name="Restore", exact=True).click()
        expect(ph.locator(".gate")).to_contain_text("Your backup is restored. Sign in", timeout=30000)
        sign_in(ph, "mom", "mom-password-1")
        ph.get_by_role("button", name="Continue").click()
        expect(ph.locator(".gate")).to_have_count(0)
        check(True, "someone from the backup signs in on the new server")
        bak.unlink()
        check(not errs, f"no page errors {errs}")
        b.close()
finally:
    for x in procs:
        x.kill()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
