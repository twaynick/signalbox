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
        expect(home.locator(".ha-tv")).to_have_count(6)
        check(home.get_by_text("Pixel phone").count() == 0, "a phone that's a player isn't on the card by itself")
        expect(home.locator('[data-part="sensors"]')).to_contain_text("70.6° · 45%")
        # Idle speakers all look the same, also when Home Assistant doesn't know the volume
        dot = home.locator(".ha-tv").filter(has_text="Den Dot")
        check("quiet" in dot.get_attribute("class") and " on" not in dot.get_attribute("class"), "an idle speaker with no known volume takes one line too")
        vol = dot.get_by_label("Den Dot volume")
        check(vol.get_attribute("aria-valuetext") == "Not known yet", "its slider says the volume isn't known")
        with page.expect_request(lambda r: r.url.endswith("/api/home/action")) as asked:
            vol.evaluate("(e) => { e.value = 40; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }")
        check(asked.value.post_data_json == {"action": "tv.volume", "entity": "media_player.den_dot", "value": 40}, "and it still sets the volume")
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
        # The camera that looks at the TV, together with the remote
        cam = dlg.locator(".tv-cam")
        check(not cam.is_visible(), "no camera until somebody picks one")
        with page.expect_response(lambda r: "/api/home/tv-camera" in r.url):
            dlg.get_by_label("Camera", exact=True).select_option(label="Living Room")
        expect(cam).to_be_visible()
        seen = cam.evaluate_handle("(e) => { const x = { n: 0 }; new MutationObserver(() => { x.n += 1 }).observe(e, { childList: true }); return x }")
        page.wait_for_timeout(3500)
        check(2 <= seen.evaluate("(x) => x.n") <= 4, "a new picture about every second")
        with page.expect_response(lambda r: "/api/home/tv-camera" in r.url):
            cam.click(position={"x": 100, "y": 100})
        expect(cam).to_have_attribute("aria-label", "Zoom out")
        sent.clear()
        dlg.get_by_role("button", name="Down", exact=True).click()
        page.wait_for_timeout(300)
        check([x.get("value") for x in sent] == ["down"], "the remote works with the camera open")
        box, padbox = cam.bounding_box(), dlg.locator(".tv-pad").bounding_box()
        check(padbox["x"] >= box["x"] + box["width"], "on a computer the camera and the remote are side by side")
        page.screenshot(path=str(OUT / "home-remote-camera.png"))
        dlg.get_by_role("button", name="Close").click()
        expect(dlg).to_have_count(0)
        asks = []
        page.on("request", lambda r: asks.append(r.url) if "camera.living_room" in r.url else None)
        tv.get_by_role("button", name="Remote for Living Room TV").click()
        expect(cam).to_have_attribute("aria-label", "Zoom out")
        check(dlg.get_by_label("Camera", exact=True).locator("option:checked").inner_text() == "Living Room", "the camera and the zoom are remembered")
        cam.click()
        expect(cam).to_have_attribute("aria-label", "Zoom in")
        dlg.get_by_role("button", name="Close").click()
        expect(dlg).to_have_count(0)
        # A connection too slow for the cameras: nothing piles up, and the remote says what's going on
        held = []
        page.route("**/api/img/homeassistant?entity=camera*", lambda r: held.append(r))
        page.wait_for_timeout(16000)
        names = [r.request.url.split("entity=")[1].split("&")[0] for r in held]
        check(len(names) == 2 == len(set(names)), f"the card waits for a camera's picture before it asks for the next {names}")
        tv.get_by_role("button", name="Remote for Living Room TV").click()
        expect(cam).to_contain_text("Loading the live picture")
        page.wait_for_timeout(200)
        check(cam.locator("img").evaluate("(e) => e.naturalWidth") > 0, "the remote starts with the picture the card already had")
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "home-remote-loading.png"))
        check(len(held) == 3 and "size=medium" in held[2].request.url, "and asks for its own camera right away")
        held[2].abort()
        expect(cam).to_contain_text("This is an older picture")
        page.unroute("**/api/img/homeassistant?entity=camera*")
        expect(cam.locator(".tv-cam-note")).to_be_hidden(timeout=8000)
        dlg.get_by_role("button", name="Close").click()
        expect(dlg).to_have_count(0)
        # Alexa: commands to press or type, for the Echo that's picked
        sent.clear()
        al = home.locator(".ha-alexa")
        al.get_by_role("button", name="Turn off all the lights").click()
        expect(page.get_by_text("Sent to Den Dot")).to_be_visible()
        al.get_by_label("Which Echo").select_option(label="Kitchen Echo")
        ask = al.get_by_label("Ask Alexa anything")
        ask.fill("set a timer for ten minutes")
        page.wait_for_timeout(10500)
        expect(ask).to_have_value("set a timer for ten minutes")
        check(ask.evaluate("(e) => e === document.activeElement"), "the card doesn't take the keyboard away while somebody types")
        ask.press("Enter")
        expect(ask).to_have_value("")
        al.get_by_role("button", name="Movie time").click()
        expect(page.get_by_text("Routine started")).to_be_visible()
        home.get_by_role("button", name="Edit Alexa commands").click()
        ed = page.locator("dialog.hd-sheet")
        ed.get_by_role("button", name="Remove").nth(1).click()
        ed.get_by_role("button", name="Add a command").click()
        ed.get_by_label("Command", exact=True).last.fill("Turn off all my lights")
        ed.get_by_label("Send it to").last.select_option(label="Office Echo")
        page.screenshot(path=str(OUT / "home-alexa-edit.png"))
        ed.get_by_role("button", name="Save").click()
        al.get_by_role("button", name="Turn off all my lights").click()
        expect(page.get_by_text("Sent to Office Echo")).to_be_visible()
        check([(x["action"], x["entity"], x.get("value")) for x in sent] == [("echo.say", "media_player.den_dot", "Turn off all the lights"), ("echo.say", "media_player.kitchen_echo", "set a timer for ten minutes"),
              ("routine.run", "button.me_example_com_movie_time", None), ("echo.say", "notify.office_echo_speak", "Turn off all my lights")], f"each command goes to the right Echo {sent}")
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
        home.get_by_role("button", name="Customize").click()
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
        expect(home.locator(".ha-tv")).to_have_count(7)
        check(home.locator(".ha-tv b").first.inner_text() == "Living Room TV", "the TV that was moved up is first")
        page.reload()
        expect(home.locator(".ha-tv")).to_have_count(7)
        names = home.locator('[data-part="switches"] .ha-toggle b').all_inner_texts()
        check(names == ["Christmas tree", "Guest mode"], f"the choice is kept after a reload {names}")
        # From Edit layout too, and back to how it was
        page.locator(".layout-bar").get_by_role("button", name="Edit layout").click()
        home.get_by_role("button", name="Sections & devices").click()
        hd.get_by_role("button", name="Reset").click()
        expect(hd.get_by_label("Show Coffee maker")).to_be_checked()
        hd.get_by_role("button", name="Done").click()
        for part in ["Lights & fans", "Blinds"]:
            page.get_by_role("group", name="What Home shows").get_by_role("button", name=part).click()
        expect(home.locator('[data-part="switches"]')).to_be_visible()
        page.get_by_role("group", name="What Home shows").get_by_role("button", name="Switches & plugs").click()
        expect(home.locator('[data-part="switches"]')).to_have_count(0)
        check(home.locator(".ha-grid > .ha-col").count() == 2, "two columns are left")
        page.get_by_role("button", name="Reset to default").click()
        page.locator(".layout-bar").get_by_role("button", name="Done").click()
        # Recent activity is short until somebody wants more
        act = home.locator(".ha-activity")
        expect(act.locator(".ha-line")).to_have_count(3)
        act.get_by_role("button", name="Show 1 more").click()
        expect(act.locator(".ha-line")).to_have_count(4)
        act.get_by_role("button", name="Show less").click()
        expect(act.locator(".ha-line")).to_have_count(3)
        # Moving sections: Recent activity to the very end, TVs above the lights
        order = lambda: home.locator("[data-part]:not([data-part=chips])").evaluate_all("(els) => els.map((e) => e.dataset.part)")
        check(order() == ["security", "lights", "switches", "blinds", "climate", "sensors", "alexa", "activity", "tvs", "cameras"], f"the usual order {order()}")
        home.get_by_role("button", name="Customize").click()
        for _ in range(2):
            hd.get_by_role("button", name="Move Recent activity down").click()
        for _ in range(6):
            hd.get_by_role("button", name="Move TVs & speakers up").click()
        hd.get_by_label("Show Temperatures").uncheck()
        page.screenshot(path=str(OUT / "home-sections.png"))
        hd.get_by_role("button", name="Done").click()
        want = ["security", "tvs", "lights", "switches", "blinds", "climate", "alexa", "cameras", "activity"]
        page.reload()
        expect(home.locator(".ha-tv")).to_have_count(6)
        check(order() == want, f"sections are where they were put {order()}")
        page.wait_for_timeout(1500)
        page.evaluate("document.querySelectorAll('.top, .tabbar').forEach((e) => { e.style.display = 'none' })")
        home.screenshot(path=str(OUT / "home-moved.png"))
        # A phone
        page.set_viewport_size({"width": 390, "height": 844})
        page.reload()
        expect(home.locator(".ha-tv")).to_have_count(6)
        page.wait_for_timeout(1500)
        check(page.evaluate("document.scrollingElement.scrollWidth <= innerWidth + 1"), "no sideways scroll on a phone")
        page.evaluate("document.querySelectorAll('.top, .tabbar').forEach((e) => { e.style.display = 'none' })")
        home.screenshot(path=str(OUT / "home-card-phone.png"))
        home.get_by_role("button", name="Remote for Living Room TV").click()
        page.wait_for_timeout(700)
        page.screenshot(path=str(OUT / "home-remote-phone.png"))
        size = page.viewport_size
        page.set_viewport_size({"width": 390, "height": 664})  # what Safari leaves on an iPhone with its bars showing
        page.wait_for_timeout(200)
        vh = 664
        ok = lambda loc: (lambda b: b["y"] >= 0 and b["y"] + b["height"] <= vh)(loc.bounding_box())
        check(ok(cam) and ok(dlg.locator(".tv-pad")) and ok(dlg.get_by_role("button", name="Back", exact=True)), "on a phone the picture, the arrows and Back are on the screen together")
        check(dlg.evaluate("(e) => e.scrollWidth <= e.clientWidth + 1"), "the remote with a camera fits a phone")
        dlg.evaluate("(e) => e.scrollTo(0, 9999)")
        page.wait_for_timeout(200)
        check(dlg.evaluate("(e) => e.scrollTop") > 50 and ok(cam), "the picture stays while the rest scrolls")
        page.screenshot(path=str(OUT / "home-remote-phone-down.png"))
        dlg.evaluate("(e) => e.scrollTo(0, 0)")
        page.set_viewport_size({"width": 844, "height": 390})
        page.wait_for_timeout(300)
        vh = 390
        check(ok(cam) and ok(dlg.locator(".tv-pad")), "and sideways the picture and all the arrows fit too")
        page.screenshot(path=str(OUT / "home-remote-sideways.png"))
        page.set_viewport_size(size)
        dlg.get_by_role("button", name="Close").click()
        home.get_by_role("button", name="Customize").click()
        expect(hd.get_by_label("Show Coffee maker")).to_be_visible()
        check(hd.evaluate("(e) => e.scrollWidth <= e.clientWidth + 1"), "the picker fits a phone")
        page.screenshot(path=str(OUT / "home-devices-phone.png"))
        hd.get_by_role("button", name="Reset").click()
        expect(hd.get_by_label("Show Temperatures")).to_be_checked()
        hd.get_by_role("button", name="Done").click()
        expect(home.locator('[data-part="sensors"]')).to_be_visible()
        check(order()[-1] == "cameras", "Reset puts the sections back")
        check(not errs, f"no script errors {errs}")
finally:
    srv.kill()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
