"""Browser check: drives SignalBox (against the pretend services) in Chromium and saves screenshots.

Run:  python3 tests/ui.py [out-dir]
Fails on any console error, page error, or a page wider than a phone screen.
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def start(*args):
    p = subprocess.Popen(["node", "tests/dev.js", *args], cwd=ROOT, stdout=subprocess.PIPE, text=True)
    line = p.stdout.readline()
    return p, json.loads(line)


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def watch(page, label, allow=()):
    """Collects errors. `allow`: HTTP statuses this part of the test causes on purpose (a wrong code, a wrong key)."""
    errs = []
    def on_console(m):
        if m.type != "error":
            return
        if any(f"status of {s} " in m.text for s in allow):
            return
        errs.append(f"{label} console: {m.text}")
    page.on("console", on_console)
    page.on("pageerror", lambda e: errs.append(f"{label} pageerror: {e}"))
    return errs


def no_sideways(page, what):
    w = page.evaluate("document.scrollingElement.scrollWidth")
    vw = page.evaluate("window.innerWidth")
    check(w <= vw + 1, f"{what}: no sideways scroll ({w} <= {vw})")


procs = []
try:
    full, info = start()
    blank, blank_info = start("--blank")
    procs += [full, blank]
    base = info["base"]

    with sync_playwright() as pw:
        b = pw.chromium.launch()

        # ---------- First run ----------
        ctx = b.new_context(viewport={"width": 1280, "height": 900})
        page = ctx.new_page()
        errs = watch(page, "setup", allow=(400, 403))
        page.goto(blank_info["base"])
        expect(page.get_by_role("heading", name="Welcome to SignalBox")).to_be_visible()
        page.screenshot(path=str(OUT / "01-setup.png"))
        page.fill("#code", "11112222")
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.fill("#pw2", "correct-horse-battery")
        page.get_by_role("button", name="Create admin account").click()
        expect(page.get_by_role("alert")).to_contain_text("setup code")
        page.fill("#code", blank_info["code"])
        page.fill("#dname", "Tanner")
        page.get_by_role("button", name="Create admin account").click()
        expect(page.get_by_text("You're in, Tanner.")).to_be_visible()
        page.screenshot(path=str(OUT / "02-connect-services.png"), full_page=True)
        # Connecting a service with the wrong key shows why
        radarr = page.locator("details.svc").first
        radarr.locator("input").first.fill(blank_info["mocks"]["radarr"])
        radarr.locator("input[type=password]").fill("wrong-key")
        radarr.get_by_role("button", name="Test and save").click()
        expect(radarr.get_by_role("alert")).to_contain_text("API key")
        radarr.locator("input[type=password]").fill("radarr-key")
        radarr.get_by_role("button", name="Test and save").click()
        expect(radarr.locator(".msg.ok")).to_contain_text("Connected")
        expect(radarr.locator("summary .pill")).to_contain_text("Connected")
        check(not errs, f"first run: no errors {errs}")
        ctx.close()

        # ---------- Admin on a desktop ----------
        ctx = b.new_context(viewport={"width": 1280, "height": 900})
        page = ctx.new_page()
        errs = watch(page, "admin")
        page.goto(base)
        expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
        page.screenshot(path=str(OUT / "03-sign-in.png"))
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("heading", name="Now playing")).to_be_visible()
        expect(page.locator("#playing .li").first).to_be_visible()
        expect(page.get_by_text("Waiting for your OK")).to_be_visible()
        page.wait_for_timeout(1500)
        page.screenshot(path=str(OUT / "04-dashboard.png"), full_page=True)
        check(page.locator(".nl .count").inner_text() == "2", "pending badge shows 2")
        # Downloads card: speed, what's left, free disk, data used, speed limit buttons
        dl = page.locator("section.card").filter(has=page.get_by_role("heading", name="Downloads"))
        expect(dl.locator(".dl-stat").filter(has_text="Free disk")).to_contain_text("812.4 GB")
        expect(dl.locator(".dl-stat").filter(has_text="This month")).to_be_visible()
        dl.get_by_role("button", name="50%").click()
        expect(page.locator(".toast").filter(has_text="limited to 50%")).to_be_visible()
        expect(dl.get_by_role("button", name="50%")).to_have_attribute("aria-pressed", "true")
        dl.get_by_role("button", name="Full").click()
        expect(page.locator(".toast").filter(has_text="full speed")).to_be_visible()
        # Finished downloads still being unpacked, moved or imported
        pp = dl.locator(".pp-box")
        expect(pp).to_contain_text("Unpacking & moving")
        expect(pp.locator(".pp-row").filter(has_text="Wicked.2024")).to_contain_text("Unpacking · 30%")
        expect(pp.locator(".pp-row").filter(has_text="Other.Show.S01")).to_contain_text("Sonarr · Importing")
        # Service tiles open the service itself; the gear goes to its settings
        svc = page.locator(".svc-tile").filter(has_text="Radarr")
        check(svc.locator(".svc-open").get_attribute("href").startswith("http://127.0.0.1:"), "Radarr tile opens Radarr")
        check(svc.locator(".svc-gear").get_attribute("href") == "#/settings/services?open=radarr", "gear opens Radarr settings")
        # Library card: find what you have, or add something new
        lib = page.locator(".libcard")
        lib.get_by_label("Search the library").fill("padd")
        expect(lib.locator(".pcard").filter(has_text="Paddington in Peru")).to_have_attribute("href", "#/movie/2")
        lib.get_by_role("button", name="Add new").click()
        lib.get_by_label("Search the library").fill("anora")
        expect(lib.locator(".res").filter(has_text="Anora").get_by_role("button", name="Add to my list")).to_be_visible()
        # Library page: On disk / Partial / Missing with counts, episode badges
        page.goto(base + "/#/library?tab=all")
        expect(page.locator("#lib-showing")).to_contain_text("Showing")
        expect(page.locator(".pcard").filter(has_text="The Bear").locator(".ebadge")).to_have_text("3/8")
        page.get_by_role("button", name="Missing").click()
        expect(page.locator(".pcard").filter(has_text="Nosferatu")).to_contain_text("Not on disk")
        page.screenshot(path=str(OUT / "04b-library-missing.png"), full_page=True)
        # Biggest first, with how much it all takes up
        page.get_by_role("button", name="On disk").click()
        page.get_by_label("Sort").select_option("size")
        expect(page.locator("#lib-showing")).to_contain_text("on disk")
        check("sort=size" in page.url, "the size sort is kept in the address")
        page.reload()
        expect(page.get_by_label("Sort")).to_have_value("size")

        page.goto(base + "/#/requests")
        expect(page.get_by_role("heading", name="Waiting for your OK")).to_be_visible()
        expect(page.locator(".li").filter(has_text="Dune: Part Two")).to_be_visible()
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "05-requests.png"), full_page=True)
        row = page.locator(".li").filter(has_text="Dune: Part Two")
        row.get_by_role("button", name="Approve").click()
        expect(page.locator(".toast").filter(has_text="Approved Dune")).to_be_visible()
        expect(page.locator(".li").filter(has_text="Dune: Part Two")).to_have_count(0)
        row = page.locator(".li").filter(has_text="Only Murders")
        row.get_by_role("button", name="Deny").click()
        row.get_by_label("Reason for denying").fill("We already have it on Hulu")
        row.get_by_role("button", name="Deny it").click()
        expect(page.get_by_text("All caught up")).to_be_visible()

        page.goto(base + "/#/downloads")
        expect(page.get_by_role("img", name="qBittorrent").first).to_be_visible()
        expect(page.locator(".pp-card .pp-row")).to_have_count(3)
        expect(page.locator(".pp-card .pp-row").filter(has_text="Moving.Movie")).to_contain_text("Moving")
        hist = page.locator("section.hist")
        expect(hist.locator(".hist-row")).to_have_count(4)
        expect(hist.locator(".hist-row").first).to_contain_text("The.Bear.S04E03")
        expect(hist.locator(".hist-totals")).to_contain_text("This month")
        page.screenshot(path=str(OUT / "06-downloads.png"), full_page=True)
        hist.get_by_role("button", name="Failed").click()
        expect(hist.locator(".hist-row")).to_have_count(1)
        expect(hist.locator(".hist-row")).to_contain_text("Repair failed")

        # A remote address: used for Open links away from home
        page.goto(base + "/#/settings/services?open=radarr")
        rd = page.locator("details.svc").first
        rd.get_by_label("Radarr remote address").fill("radarr.example.com")
        rd.get_by_role("button", name="Save changes").click()
        expect(rd.locator(".msg.ok")).to_contain_text("Connected")
        expect(rd.get_by_label("Radarr remote address")).to_have_value("http://radarr.example.com")
        expect(rd.get_by_role("link", name="away ↗")).to_have_attribute("href", "http://radarr.example.com")
        page.goto(base + "/#/movie/2")
        page.get_by_role("button", name="More actions").click()
        check(page.get_by_role("menuitem", name="Open in Radarr ↗").get_attribute("href").startswith("http://127.0.0.1:"), "at home, Open in Radarr uses the LAN address")
        page.keyboard.press("Escape")

        # Delete files: pick, see the size, confirm twice
        page.get_by_role("button", name="More actions").click()
        page.get_by_role("menuitem", name="Delete files…").click()
        dlg = page.locator("dialog.del")
        expect(dlg.get_by_text("Delete the file, keep the movie")).to_be_visible()
        go = dlg.locator("button[type=submit]")
        expect(go).to_contain_text("Delete ·")
        go.click()
        expect(go).to_contain_text("Yes, delete")
        page.screenshot(path=str(OUT / "06b-delete-files.png"))
        go.click()
        expect(page.locator(".toast").filter(has_text="Deleted the file for Paddington")).to_be_visible()

        page.goto(base + "/#/settings/services")
        expect(page.get_by_role("heading", name="Settings")).to_be_visible()
        page.locator("details.svc").nth(2).locator("summary").click()
        page.screenshot(path=str(OUT / "07-settings-services.png"), full_page=True)
        page.goto(base + "/#/settings/people")
        expect(page.get_by_text("@mom")).to_be_visible()
        page.screenshot(path=str(OUT / "08-settings-people.png"), full_page=True)
        page.goto(base + "/#/settings/requests")
        expect(page.get_by_role("heading", name="Movies → Radarr")).to_be_visible()
        page.screenshot(path=str(OUT / "09-settings-requests.png"), full_page=True)
        check(not errs, f"admin pages: no errors {errs}")
        ctx.close()

        # ---------- Away from home: the same server under a public name ----------
        away = pw.chromium.launch(args=["--host-resolver-rules=MAP signalbox.example.test 127.0.0.1", "--no-proxy-server"])
        actx = away.new_context(viewport={"width": 1280, "height": 900})
        ap = actx.new_page()
        ap.goto(base.replace("127.0.0.1", "signalbox.example.test"))
        ap.fill("#user", "tanner")
        ap.fill("#pw", "correct-horse-battery")
        ap.get_by_role("button", name="Sign in").click()
        expect(ap.get_by_role("heading", name="Now playing")).to_be_visible()
        expect(ap.locator(".svc-tile").filter(has_text="Radarr").locator(".svc-open")).to_have_attribute("href", "http://radarr.example.com")
        expect(ap.locator(".svc-tile").filter(has_text="Sonarr").locator(".svc-open")).to_have_attribute("href", re.compile(r"^http://127\.0\.0\.1:"))
        ap.goto(base.replace("127.0.0.1", "signalbox.example.test") + "/#/movie/2")
        ap.get_by_role("button", name="More actions").click()
        expect(ap.get_by_role("menuitem", name="Open in Radarr ↗")).to_have_attribute("href", "http://radarr.example.com/movie/516729")
        away.close()

        # ---------- Mom on a phone ----------
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = ctx.new_page()
        errs = watch(page, "member")
        page.goto(base)
        page.fill("#user", "mom")
        page.fill("#pw", "mom-password-1")
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("heading", name="My list")).to_be_visible()
        expect(page.locator(".li").filter(has_text="Conclave")).to_be_visible()
        check(page.get_by_role("link", name="Requests").count() == 0, "members don't see Requests")
        check(page.get_by_role("link", name="Settings").count() == 0, "members don't see Settings")
        page.wait_for_timeout(800)
        page.screenshot(path=str(OUT / "10-phone-dashboard.png"), full_page=True)
        no_sideways(page, "phone dashboard")

        page.goto(base + "/#/list")
        expect(page.locator(".mi").filter(has_text="Conclave")).to_contain_text("Downloading")
        expect(page.locator(".mi").filter(has_text="Only Murders")).to_contain_text("We already have it on Hulu")
        expect(page.locator(".mi").filter(has_text="Dune: Part Two")).to_contain_text("Searching")
        expect(page.locator(".mi").filter(has_text="The Bear")).to_contain_text("3 of 8 ready")
        page.screenshot(path=str(OUT / "11-phone-my-list.png"), full_page=True)
        no_sideways(page, "phone my list")

        page.fill("#find", "wild")
        expect(page.locator(".res").filter(has_text="The Wild Robot")).to_be_visible()
        page.locator(".res").filter(has_text="The Wild Robot").get_by_role("button", name="Add to my list").click()
        expect(page.locator(".toast").filter(has_text="Added The Wild Robot")).to_contain_text("Waiting for the admin")
        expect(page.locator(".mi").filter(has_text="The Wild Robot")).to_contain_text("Waiting for OK")
        page.screenshot(path=str(OUT / "12-phone-added.png"))
        no_sideways(page, "phone search")

        # Scan to link on a phone: signed out first, then straight to the TV and one Link button
        import urllib.request
        req = urllib.request.Request(base + "/api/tv/pair/start", data=b'{"deviceName":"Kitchen TV","model":"Roku Streaming Stick"}', headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        pair = json.loads(urllib.request.urlopen(req).read())
        ctx2 = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        p2 = ctx2.new_page()
        errs2 = watch(p2, "scan to link", allow=(404,))
        p2.goto(base + "/link?code=" + pair["code"])
        expect(p2.get_by_text("Sign in to link your TV.")).to_be_visible()
        p2.fill("#user", "mom")
        p2.fill("#pw", "mom-password-1")
        p2.get_by_role("button", name="Sign in").click()
        expect(p2.locator(".link-tv")).to_contain_text("Kitchen TV")
        check(p2.get_by_label("Shared TV").count() == 0, "members can't make a shared TV")
        p2.screenshot(path=str(OUT / "13-phone-link-tv.png"))
        no_sideways(p2, "phone link page")
        p2.get_by_role("button", name="Link", exact=True).click()
        expect(p2.get_by_role("heading", name="Linked")).to_be_visible()
        poll = urllib.request.Request(base + "/api/tv/pair/poll", data=json.dumps({"pairId": pair["pairId"], "poll": pair["poll"]}).encode(), headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        check(json.loads(urllib.request.urlopen(poll).read())["status"] == "linked", "the TV picks up the link")
        # A code that's gone: say so and offer the box to type it
        p2.goto(base + "/link?code=ZZZ-ZZZ")
        expect(p2.get_by_role("alert")).to_contain_text("doesn't match a TV")
        expect(p2.get_by_label("Code shown on the TV")).to_be_visible()
        check(not errs2, f"scan to link: no errors {errs2}")
        ctx2.close()

        check(not errs, f"member pages: no errors {errs}")
        ctx.close()
        b.close()
finally:
    for p in procs:
        p.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
