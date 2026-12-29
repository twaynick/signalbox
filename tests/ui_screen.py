"""Browser check for a VM's screen inside SignalBox: the picture, keys, clicks, a phone's keyboard, zoom, reconnect.

Run:  python3 tests/ui_screen.py [out-dir]
"""
import json
import os
import ssl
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


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=os.environ)
try:
    info = json.loads(srv.stdout.readline())
    ctx = ssl._create_unverified_context()  # the pretend Proxmox signs its own certificate
    req = urllib.request.Request(info["mocks"]["proxmox"] + "/__vnc")
    key = subprocess.check_output(["node", "-e", "import('./tests/mock.js').then((m) => { console.log(m.KEYS.proxmox); process.exit(0); })"], cwd=ROOT, text=True).strip()
    req.add_header("Authorization", "PVEAPIToken=" + key)
    vnc = lambda: json.loads(urllib.request.urlopen(req, context=ctx).read())
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, size in (("computer", (1280, 900)), ("phone", (393, 852))):
            phone = name == "phone"
            page = browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=phone, is_mobile=phone).new_page()
            page.set_default_timeout(15000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text and "ERR_" not in m.text else None)
            page.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
            page.goto(info["base"])
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            row = page.locator("#servers .guest").filter(has_text="homeassistant")
            row.wait_for()
            page.wait_for_timeout(1500)
            if phone:
                page.locator("#servers").get_by_role("button", name="Show").last.click()
            row.get_by_role("button", name="Screen").click()
            dlg = page.locator("dialog.scr-sheet")
            expect(dlg.locator(".term-state")).to_have_text("Connected")
            page.wait_for_timeout(500)
            page.screenshot(path=str(OUT / f"screen-{name}.png"))
            canvas = dlg.locator("canvas")
            colors = canvas.evaluate("c => [80, 240, 400, 560].map(x => [...c.getContext('2d').getImageData(x, 200, 1, 1).data].slice(0, 3))")
            check(colors == [[20, 90, 200], [220, 60, 60], [40, 170, 90], [240, 200, 60]], f"{name}: the picture is right {colors}")
            box = canvas.bounding_box()
            area = dlg.locator(".scr-box").bounding_box()
            check(box["width"] <= area["width"] + 1 and box["height"] <= area["height"] + 1, f"{name}: the whole screen fits")
            at = (box["x"] + box["width"] / 4, box["y"] + box["height"] / 2)
            if phone:
                page.touchscreen.tap(*at)
            else:
                page.mouse.click(*at)
            page.wait_for_timeout(1300)
            clicks = vnc()["clicks"]
            check(any(c[0] == 1 and abs(c[1] - 160) < 4 and abs(c[2] - 200) < 4 for c in clicks), f"{name}: a click lands where it's pointed {clicks[:2]}")
            before = len(vnc()["keys"])
            if phone:
                keys = dlg.locator(".term-keys")
                keys.get_by_role("button", name="Keyboard").click()
                page.keyboard.type("aB")
                page.keyboard.press("Backspace")
                page.keyboard.press("Enter")
                page.wait_for_timeout(300)
                got = vnc()["keys"][before:]
                check(got == ["+61", "-61", "+ffe1", "+42", "-42", "-ffe1", "+ff08", "-ff08", "+ff0d", "-ff0d"], f"phone: its keyboard types {got}")
                before = len(vnc()["keys"])
                keys.get_by_role("button", name="Ctrl", exact=True).click()
                expect(keys.get_by_role("button", name="Ctrl", exact=True)).to_have_attribute("aria-pressed", "true")
                page.keyboard.type("c")
                page.wait_for_timeout(300)
                got = vnc()["keys"][before:]
                check(got == ["+ffe3", "+63", "-63", "-ffe3"], f"phone: Ctrl holds for one key {got}")
                expect(keys.get_by_role("button", name="Ctrl", exact=True)).to_have_attribute("aria-pressed", "false")
                keys.get_by_role("button", name="Zoom").click()
                page.wait_for_timeout(300)
                check(canvas.evaluate("c => c.getBoundingClientRect().width >= c.width"), "phone: Zoom shows it at its real size")
                page.screenshot(path=str(OUT / "screen-phone-zoom.png"))
                keys.get_by_role("button", name="Zoom").click()
            else:
                page.keyboard.press("x")
                page.wait_for_timeout(200)
                check(vnc()["keys"][before:] == ["+78", "-78"], "computer: its keyboard types")
                page.keyboard.press("Escape")
                expect(dlg).to_be_visible()
            before = len(vnc()["keys"])
            dlg.locator(".btn:visible", has_text="Type a text").click()
            page.get_by_label("Text to paste").fill("Pw_9!")
            page.get_by_role("button", name="Type it").click()
            page.wait_for_timeout(500)
            downs = [k for k in vnc()["keys"][before:] if k[0] == "+" and k != "+ffe1"]
            check(downs == ["+50", "+77", "+5f", "+39", "+21"], f"{name}: a text is typed out {downs}")
            before = len(vnc()["keys"])
            dlg.locator(".btn:visible", has_text="Ctrl+Alt+Del").click()
            page.wait_for_timeout(200)
            check(vnc()["keys"][before:][:3] == ["+ffe3", "+ffe9", "+ffff"], f"{name}: Ctrl+Alt+Del")
            wide = dlg.evaluate("e => [e.scrollWidth, e.clientWidth]")
            check(wide[0] <= wide[1], f"{name}: nothing sticks out {wide}")
            dlg.get_by_role("button", name="Close screen").click()
            expect(dlg).to_have_count(0)
            page.wait_for_timeout(300)
            check(vnc()["open"] is False, f"{name}: closing it closes Proxmox's side")
            check(not errors, f"{name}: no errors ({errors[:3]})")
        browser.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
