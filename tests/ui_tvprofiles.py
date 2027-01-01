"""Browser check for "Who's watching?" on a shared TV in the TV web app: adding a profile with arrow keys, and the order set on the web.

Run:  python3 tests/ui_tvprofiles.py [out-dir]        (TV_OLD=1 for the layout old TVs get)
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests" / "roku"))
from drive import art_png  # noqa: E402  (made-up posters, same as the Roku screenshots)

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
OLD = "?oldtv=1" if os.environ.get("TV_OLD") else ""
H = {"X-SignalBox": "1"}
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=dict(os.environ, SB_MOCK_ART="1"))
base = json.loads(proc.stdout.readline())["base"]
errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        def context(**kw):
            ctx = b.new_context(**kw)
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            page = ctx.new_page()
            page.set_default_timeout(5000)
            page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
            page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
            return ctx, page

        web, w = context(viewport={"width": 1280, "height": 900})
        w.goto(base)
        w.fill("#user", "tanner")
        w.fill("#pw", "correct-horse-battery")
        w.get_by_role("button", name="Sign in").click()
        w.wait_for_timeout(1500)
        web.request.post(f"{base}/api/me/avatar", data={"avatar": "fox"}, headers=H)

        tvc, t = context(viewport={"width": 1920, "height": 1080})
        start = tvc.request.post(f"{base}/api/tv/pair/start", data={"deviceName": "Den TV"}, headers=H).json()
        web.request.post(f"{base}/api/tvs/link", data={"code": start["code"], "shared": True}, headers=H)
        got = tvc.request.post(f"{base}/api/tv/pair/poll", data={"pairId": start["pairId"], "poll": start["poll"]}, headers=H).json()
        t.goto(f"{base}/tv/{OLD}")
        t.evaluate("(x) => localStorage.setItem('sbtv', JSON.stringify(x))", {"token": got["token"], "mediaKey": got["mediaKey"], "shared": True, "name": "Den TV"})
        t.reload()

        def ready():
            expect(t.locator(".face-pick").first).to_be_visible()
            t.wait_for_selector("#splash", state="detached")

        def k(*keys):
            for key in keys:
                t.keyboard.press(key)
                t.wait_for_timeout(280)

        names = lambda: [x.replace(" · PIN", "") for x in t.locator(".screen:not([hidden]) .face-pick .nm").all_inner_texts()]  # noqa: E731
        on = lambda: t.locator(".screen:not([hidden]) .on").last.inner_text()  # noqa: E731
        ready()
        check(names() == ["Tanner", "Mom", "Jake", "Add profile"], f"everyone, and Add profile after them {names()}")
        t.screenshot(path=str(OUT / "tv-profiles.png"))

        check(t.locator("text=Move profiles").count() == 0, "nothing to move them with: that's on the web")

        # ---- The order, on the web ----
        w.goto(f"{base}/#/settings/people")
        rows = w.locator(".who-row")
        expect(rows).to_have_count(3)
        web_names = lambda: w.locator(".who-row b").all_inner_texts()  # noqa: E731
        w.get_by_role("button", name="Move Jake up").click()
        expect(w.locator("text=Saved. Shared TVs show it")).to_be_visible()
        check(web_names() == ["Tanner", "Jake", "Mom"], f"the arrows move someone {web_names()}")
        rows.nth(2).drag_to(rows.nth(0), target_position={"x": 60, "y": 4})
        w.wait_for_timeout(500)
        check(web_names() == ["Mom", "Tanner", "Jake"], f"and so does dragging {web_names()}")
        rows.nth(0).scroll_into_view_if_needed()
        w.screenshot(path=str(OUT / "web-profile-order.png"))
        w.reload()
        expect(rows).to_have_count(3)
        check(web_names() == ["Mom", "Tanner", "Jake"], "it's kept")
        w.set_viewport_size({"width": 390, "height": 844})
        rows.nth(0).scroll_into_view_if_needed()
        w.wait_for_timeout(300)
        w.screenshot(path=str(OUT / "web-profile-order-phone.png"))
        check(w.evaluate("document.documentElement.scrollWidth <= innerWidth"), "it fits a phone")
        w.set_viewport_size({"width": 1280, "height": 900})
        t.reload()
        ready()
        check(names() == ["Mom", "Tanner", "Jake", "Add profile"], f"and the TV follows it {names()}")

        # ---- Adding: no admin has a PIN, so none is asked ----
        k("ArrowRight", "ArrowRight", "ArrowRight", "Enter")
        check(t.is_visible("text=They get their own Watchlist"), "Add profile asks for a name")
        k("Enter")
        check(t.is_visible("text=Type a name"), "it wants one")
        t.keyboard.type("mom")
        k("Enter", "Enter")
        t.wait_for_timeout(400)
        check(t.is_visible("text=Someone else here goes by that name") and t.input_value("#tv-new") == "mom", "a name that's taken is said, and stays typed")
        t.fill("#tv-new", "Mia Rose")
        k("Enter")
        t.screenshot(path=str(OUT / "tv-profiles-limit.png"))
        k("ArrowDown", "ArrowDown", "Enter")
        expect(t.locator("text=Hi Mia Rose, pick your picture")).to_be_visible()
        check(True, "then it's her first-time questions")
        t.screenshot(path=str(OUT / "tv-profiles-welcome.png"))
        people = web.request.get(f"{base}/api/people").json()
        mia = next(p for p in (people.get("people") or people.get("users")) if p["displayName"] == "Mia Rose")
        check([mia["role"], mia["limit"], mia["noPassword"], mia["username"]] == ["member", "kids", True, "mia-rose"], f"a member with the Kids limit and no password {mia}")

        # ---- The web says so, and can give her a password ----
        w.goto(f"{base}/#/settings/people")
        w.reload()  # it was on this page already
        li = w.locator(".li", has_text="@mia-rose")
        expect(li.locator("text=Shared TVs only")).to_be_visible()
        li.get_by_role("button", name="Set a password").click()
        li.get_by_label("New password for Mia Rose").fill("mia-password-1")
        w.screenshot(path=str(OUT / "web-people-tv-profile.png"))
        li.get_by_role("button", name="Set", exact=True).click()
        expect(w.locator("text=Shared TVs only")).to_have_count(0)
        check(True, "with a password she's like everyone else")

        # ---- Every admin has a PIN: adding asks for it ----
        web.request.post(f"{base}/api/me/pin", data={"pin": "2468"}, headers=H)
        for n in range(4):
            web.request.post(f"{base}/api/people", data={"displayName": f"Guest {n + 1}", "username": f"guest{n + 1}", "password": "guest-password-1"}, headers=H)
        t.evaluate("sessionStorage.removeItem('sbtv.profile')")
        t.reload()
        ready()
        check(len(names()) == 9, "two rows")
        t.screenshot(path=str(OUT / "tv-profiles-two-rows.png"))
        box = t.locator(".face-pick").last.bounding_box()
        check(box["y"] + box["height"] < 1070, f"and it all fits {box}")
        trail = []
        for key in ("ArrowRight", "ArrowRight", "ArrowDown", "ArrowRight"):
            k(key)
            trail.append(on().split("\n")[-1])
        check(on() == "Add profile", f"on Add profile {trail}")
        k("Enter")
        t.keyboard.type("Sam")
        k("Enter", "Enter")
        check(t.is_visible("text=Adding a profile needs an admin's 4-number PIN."), "an admin's PIN is asked")
        t.keyboard.type("1111", delay=60)
        t.wait_for_timeout(800)
        check(t.is_visible("text=That isn't an admin's PIN"), "a wrong one is said")
        t.screenshot(path=str(OUT / "tv-profiles-pin.png"))
        t.keyboard.type("2468", delay=60)
        expect(t.locator("text=Hi Sam, pick your picture")).to_be_visible()
        check(True, "the right one adds him")

        # ---- Three rows scroll ----
        for n in range(4, 9):
            web.request.post(f"{base}/api/people", data={"displayName": f"Guest {n + 1}", "username": f"guest{n + 1}", "password": "guest-password-1"}, headers=H)
        t.evaluate("sessionStorage.removeItem('sbtv.profile')")
        t.reload()
        ready()
        k("ArrowDown", "ArrowDown")
        t.wait_for_timeout(400)
        r = t.locator(".face-pick.on").bounding_box()
        check(r["y"] + r["height"] < 1060, f"the third row scrolls into view {r}")
        t.screenshot(path=str(OUT / "tv-profiles-three-rows.png"))
        errs[:] = [e for e in errs if "409" not in e and "403" not in e]
        check(not errs, f"no errors {errs[:4]}")
        b.close()
finally:
    proc.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
