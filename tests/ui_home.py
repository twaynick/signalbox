"""Browser check for the Home card: TVs and their remote, plugs, blinds, temperatures, and picking which devices show.

Run:  python3 tests/ui_home.py [out-dir]
"""
import json
import subprocess
import sys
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


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        ctx = pw.chromium.launch().new_context(viewport={"width": 1440, "height": 1000})
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        page = ctx.new_page()
        errs, sent = [], []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("request", lambda r: sent.append(r.post_data_json) if r.url.endswith("/api/home/action") else None)
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        home = page.locator("#home")
        tv = home.locator(".ha-tv").filter(has_text="Living Room TV")
        expect(tv).to_contain_text("SignalBox")
        page.wait_for_timeout(1500)
        page.evaluate("document.querySelectorAll('.top, .tabbar').forEach((e) => { e.style.display = 'none' })")
        home.screenshot(path=str(OUT / "home-card.png"))
        expect(home.locator(".ha-tv")).to_have_count(3)
        check(home.get_by_text("Pixel phone").count() == 0, "a phone that's a player isn't on the card by itself")
        expect(home.locator('[data-part="sensors"]')).to_contain_text("70.6° · 45%")
        # A TV that's off: only power and the remote
        off = home.locator(".ha-tv").filter(has_text="Bedroom TV")
        expect(off).to_contain_text("Off")
        check(off.get_by_role("button").count() == 2, "a TV that's off only has power and its remote")
        off.get_by_role("button", name="Turn on Bedroom TV").click()
        expect(off.get_by_role("button", name="Turn off Bedroom TV")).to_be_visible()
        tv.get_by_role("button", name="Pause: Living Room TV").click()
        expect(tv).to_contain_text("Paused")
        # Speaker: a volume slider
        home.get_by_label("Kitchen speaker volume").evaluate("(e) => { e.value = 60; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }")
        expect(home.get_by_label("Kitchen speaker volume")).to_have_value("60")
        # The remote
        sent.clear()
        tv.get_by_role("button", name="Remote for Living Room TV").click()
        dlg = page.locator("dialog.tv-sheet")
        for name in ["Up", "Up", "OK"]:
            dlg.get_by_role("button", name=name, exact=True).click()
        page.keyboard.press("ArrowLeft")
        dlg.get_by_label("Type on the TV").fill("the bear")
        dlg.get_by_label("Type on the TV").press("Enter")
        expect(dlg.get_by_label("Type on the TV")).to_have_value("")
        dlg.get_by_role("button", name="Netflix").click()
        expect(dlg.get_by_role("button", name="Netflix")).to_have_attribute("aria-pressed", "true")
        check([(x["action"], x.get("value")) for x in sent] == [("tv.key", "up"), ("tv.key", "up"), ("tv.key", "ok"), ("tv.key", "left"), ("tv.text", "the bear"), ("tv.app", "Netflix")], f"the remote sends each press in order {sent}")
        page.screenshot(path=str(OUT / "home-remote.png"))
        dlg.get_by_role("button", name="Close").click()
        expect(dlg).to_have_count(0)
        # Plugs and blinds
        home.locator(".ha-toggle").filter(has_text="Christmas tree").click()
        expect(home.locator('[data-part="switches"]')).to_contain_text("2 on")
        door = home.locator(".ha-blind").filter(has_text="Side door")
        door.get_by_role("button", name="Open Side door").click()
        expect(door).to_contain_text("Closed")
        door.get_by_text("Open?").click()
        expect(door.locator("small")).to_have_text("Open")
        home.locator(".ha-blind").filter(has_text="Blinds").get_by_role("button", name="Close Blinds").click()
        expect(home.locator(".ha-blind").filter(has_text="Blinds").locator("small")).to_contain_text("Closed")
        # Picking what shows, and in what order
        home.get_by_role("button", name="Devices").click()
        hd = page.locator("dialog.hd-sheet")
        expect(hd.get_by_label("Show Coffee maker")).to_be_checked()
        expect(hd.get_by_label("Show Guest mode")).not_to_be_checked()
        hd.get_by_label("Show Coffee maker").uncheck()
        hd.get_by_label("Show Guest mode").check()
        hd.get_by_role("button", name="Move Living Room TV up").click()
        hd.get_by_label("Show Pixel phone").check()
        page.screenshot(path=str(OUT / "home-devices.png"))
        hd.get_by_label("Find a device").fill("porch")
        expect(hd.locator(".hd-row:visible")).to_have_count(1)
        hd.get_by_role("button", name="Done").click()
        expect(home.locator(".ha-tv")).to_have_count(4)
        check(home.locator(".ha-tv b").first.inner_text() == "Living Room TV", "the TV that was moved up is first")
        page.reload()
        expect(home.locator(".ha-tv")).to_have_count(4)
        names = home.locator('[data-part="switches"] .ha-toggle b').all_inner_texts()
        check(names == ["Christmas tree", "Guest mode"], f"the choice is kept after a reload {names}")
        # From Edit layout too, and back to how it was
        page.locator(".layout-bar").get_by_role("button", name="Edit layout").click()
        home.get_by_role("button", name="Choose devices").click()
        hd.get_by_role("button", name="Reset").click()
        expect(hd.get_by_label("Show Coffee maker")).to_be_checked()
        hd.get_by_role("button", name="Done").click()
        for part in ["Lights & fans", "Blinds"]:
            page.get_by_role("group", name="What Home shows").get_by_role("button", name=part).click()
        expect(home.locator('[data-part="switches"]')).to_be_visible()
        page.get_by_role("group", name="What Home shows").get_by_role("button", name="Switches & plugs").click()
        expect(home.locator(".ha-mid")).to_be_hidden()
        page.get_by_role("button", name="Reset to default").click()
        page.locator(".layout-bar").get_by_role("button", name="Done").click()
        # A phone
        page.set_viewport_size({"width": 390, "height": 844})
        page.reload()
        expect(home.locator(".ha-tv")).to_have_count(3)
        page.wait_for_timeout(1500)
        check(page.evaluate("document.scrollingElement.scrollWidth <= innerWidth + 1"), "no sideways scroll on a phone")
        page.evaluate("document.querySelectorAll('.top, .tabbar').forEach((e) => { e.style.display = 'none' })")
        home.screenshot(path=str(OUT / "home-card-phone.png"))
        home.get_by_role("button", name="Remote for Living Room TV").click()
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT / "home-remote-phone.png"))
        dlg.get_by_role("button", name="Close").click()
        home.get_by_role("button", name="Devices").click()
        expect(hd.get_by_label("Show Coffee maker")).to_be_visible()
        check(hd.evaluate("(e) => e.scrollWidth <= e.clientWidth + 1"), "the picker fits a phone")
        page.screenshot(path=str(OUT / "home-devices-phone.png"))
        check(not errs, f"no script errors {errs}")
finally:
    srv.kill()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
