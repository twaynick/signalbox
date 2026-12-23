"""Browser check for subtitles: picture ones (Blu-ray, DVD) on the web, a phone and the TV page, and the timing and size controls.

Run:  python3 tests/ui_subs.py [out-dir]
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def wait_js(page, expr, timeout=15000):
    waited = 0
    while waited < timeout:
        if page.evaluate(expr):
            return True
        page.wait_for_timeout(100)
        waited += 100
    raise AssertionError(f"timed out waiting for: {expr}")


def film(path):
    """A widescreen film with its black bars cut off (2.4:1), and subtitles drawn for the whole 1920x1080 disc picture"""
    font = ImageFont.truetype(str(ROOT / "roku" / "fonts" / "Exo2-ExtraBold.ttf"), 54)
    tmp = Path(tempfile.mkdtemp())
    cues = []
    for i, (s, e, y, text) in enumerate([(2, 6, 930, "You said the bridge was closed."), (8, 11, 950, "It is. That's why we're taking it."), (13, 16, 60, "NORTH GATE, 1962")]):
        im = Image.new("L", (1100, 90), 0)
        d = ImageDraw.Draw(im)
        d.text((550, 45), text, font=font, fill=1, anchor="mm", stroke_width=5, stroke_fill=2)
        im = im.point(lambda v: v if v in (1, 2) else 0)
        (tmp / f"{i}.raw").write_bytes(im.tobytes())
        cues.append({"s": s, "e": e, "x": 410, "y": y, "w": 1100, "h": 90, "f": str(tmp / f"{i}.raw")})
    js = "import{sup}from'./tests/pgs.js';import{readFileSync as r,writeFileSync as w}from'node:fs';w(process.argv[2],sup(JSON.parse(process.argv[1]).map((c)=>({...c,px:r(c.f)}))))"
    subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(cues), str(tmp / "s.sup")], cwd=ROOT, check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-copyts", "-f", "lavfi", "-i", "gradients=size=960x400:rate=24:c0=0x1b3a5c:c1=0xc9713b:c2=0x2b1b3d:nb_colors=3:seed=4:speed=0.01:duration=20",
                    "-f", "lavfi", "-i", "sine=frequency=330:duration=20", "-i", str(tmp / "s.sup"), "-map", "0:v", "-map", "1:a", "-map", "2:s",
                    "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-c:s", "copy", "-metadata:s:s:0", "language=eng", str(path)], check=True)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
info = json.loads(proc.stdout.readline())
base = info["base"]
film(Path(info["media"]) / "tv/The Bear/Season 04/The.Bear.S04E03.1080p.mkv")
errs = []
PIC = "document.querySelector('.vcap.pics img')"
SHOWN = f"(() => {{ const i = {PIC}; return !!i && i.complete && i.naturalWidth > 0; }})()"


def at(page, t):
    page.evaluate(f"(() => {{ const v = document.querySelector('video'); v.pause(); v.currentTime = {t}; }})()")


def box(page):
    return page.evaluate(f"(() => {{ const r = {PIC}.getBoundingClientRect(); return {{ x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom }}; }})()")


def ready(page):
    wait_js(page, "(() => { const v = document.querySelector('video'); return v && v.readyState >= 2; })()", 25000)


def web(b, size, name, **more):
    ctx = b.new_context(viewport=size, **more)
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errs.append(f"{name}: {e}"))
    page.on("console", lambda m: errs.append(f"{name}: {m.text}") if m.type == "error" and "ERR_FAILED" not in m.text else None)
    page.goto(base)
    page.fill("#user", "mom")
    page.fill("#pw", "mom-password-1")
    page.get_by_role("button", name="Sign in").click()
    page.wait_for_selector("#user", state="detached")
    return page


try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        # ---------- A laptop ----------
        page = web(b, {"width": 1280, "height": 720}, "laptop")
        page.goto(base + "/#/watch/episode/303?from=0")
        ready(page)
        expect(page.get_by_label("Subtitle timing and size", exact=True).first).to_be_hidden()
        page.get_by_label("Subtitles", exact=True).select_option(label="English · Picture")
        at(page, 3)
        wait_js(page, SHOWN)
        check(True, "a picture subtitle shows")
        page.evaluate("document.querySelector('.watch').classList.add('idle')")
        page.wait_for_timeout(300)
        r = box(page)
        # The film is 533 px tall in the middle of a 720 px window; the disc's canvas is the whole 1280x720
        check(abs(r["x"] + r["w"] / 2 - 640) < 3 and 612 < r["y"] < 640 and 660 < r["b"] < 690, f"it's where the disc had it, in the black bar ({r})")
        page.screenshot(path=str(OUT / "90-picture-subs.png"))
        page.mouse.move(300, 300)
        page.wait_for_timeout(300)
        check(box(page)["b"] <= 720 - 149, "it moves up out of the way of the controls")
        at(page, 7)
        wait_js(page, f"!{PIC}")
        at(page, 14)
        wait_js(page, SHOWN)
        check(box(page)["y"] < 60, "one from the top of the picture stays at the top")
        # Timing: 7.4 s is before the second one (8.0 s) until it's moved earlier
        at(page, 7.4)
        wait_js(page, f"!{PIC}")
        page.get_by_role("button", name="Subtitle timing and size").click()
        menu = page.locator(".capmenu")
        expect(menu).to_be_visible()
        expect(menu.locator(".capline output")).to_have_text("As in the file")
        page.get_by_role("button", name="Half a second earlier").click()
        page.get_by_role("button", name="A tenth of a second earlier").click(click_count=2, delay=20)
        expect(menu.locator(".capline output")).to_have_text("0.7 s earlier")
        wait_js(page, SHOWN)
        check(True, "moving the timing earlier brings the next one on")
        small = box(page)
        for _ in range(3):
            page.get_by_role("button", name="Bigger", exact=True).click()
        big = box(page)
        check(abs(big["w"] / small["w"] - 2) < 0.02 and abs((big["x"] + big["w"] / 2) - 640) < 3 and big["b"] <= 571, f"twice the size, still centred and clear of the controls ({small} {big})")
        check(page.get_by_role("button", name="Bigger", exact=True).is_disabled(), "200% is the biggest")
        page.wait_for_timeout(3300)
        page.evaluate("document.querySelector('video').play()")
        page.mouse.move(320, 320)
        page.wait_for_timeout(3400)
        check(not page.evaluate("document.querySelector('.watch').classList.contains('idle')"), "the controls stay while the menu is open")
        page.evaluate("document.querySelector('video').pause()")
        at(page, 8)
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "91-subs-menu.png"))
        page.keyboard.press("Escape")
        expect(menu).to_be_hidden()
        check("#/watch/" in page.url, "Escape closes the menu, not the player")
        page.locator("body").press("h")
        expect(page.locator(".capnote")).to_have_text("Subtitles: 0.6 s earlier")
        page.locator("body").press("g")
        # Kept: the timing for this title, the size for everything
        page.reload()
        ready(page)
        page.get_by_role("button", name="Subtitle timing and size").click()
        expect(menu.locator(".capline output")).to_have_text("0.7 s earlier")
        page.get_by_role("button", name="Reset the timing").click()
        expect(menu.locator(".capline output")).to_have_text("As in the file")
        check(True, "the timing is remembered, and resets")
        # Text subtitles use the same controls
        page.goto(base + "/#/watch/movie/2?from=0")
        ready(page)
        page.get_by_label("Subtitles", exact=True).select_option(label="English")
        at(page, 2)
        expect(page.locator(".vcap")).to_have_text("A bear from Peru")
        px = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.vcap span')).fontSize)")
        check(60 < px < 70, f"text ones are twice the size too ({px})")
        for _ in range(3):
            page.locator("body").press("g")
        at(page, 9.8)
        expect(page.locator(".vcap")).to_have_text("Marmalade")
        check(True, "and move with G and H")
        # Converted video starts partway in; the pictures still line up. The DVD kind, this time
        page.goto(base + "/#/watch/episode/302?from=0")
        ready(page)
        labels = page.get_by_label("Subtitles", exact=True).locator("option").all_inner_texts()
        check(labels == ["Subtitles off", "English · Picture", "Spanish · Forced · Picture"], f"labels say which are pictures ({labels})")
        page.get_by_label("Quality").select_option(index=page.get_by_label("Quality").locator("option").count() - 1) if page.get_by_label("Quality").is_visible() else None
        page.get_by_label("Subtitles", exact=True).select_option(label="Spanish · Forced · Picture")
        at(page, 13)
        wait_js(page, SHOWN)
        check(True, "DVD subtitles show")
        page.get_by_label("Subtitles", exact=True).select_option(label="Subtitles off")
        wait_js(page, f"!{PIC}")
        expect(page.get_by_role("button", name="Subtitle timing and size")).to_have_count(0)
        check(True, "off means off")

        # ---------- A phone ----------
        phone = web(b, {"width": 390, "height": 844}, "phone", device_scale_factor=2, is_mobile=True, has_touch=True)
        phone.goto(base + "/#/watch/episode/303?from=0")
        ready(phone)
        phone.get_by_label("Subtitles", exact=True).select_option(label="English · Picture")
        at(phone, 3)
        wait_js(phone, SHOWN)
        r = box(phone)
        check(r["x"] >= 0 and r["x"] + r["w"] <= 390 and r["b"] < 700, f"on a phone it's by the picture ({r})")
        phone.get_by_role("button", name="Subtitle timing and size").tap()
        m = phone.locator(".capmenu").bounding_box()
        check(m["x"] >= 0 and m["x"] + m["width"] <= 390 and m["y"] > 0, f"the menu fits ({m})")
        phone.wait_for_timeout(300)
        phone.screenshot(path=str(OUT / "92-subs-phone.png"))
        phone.set_viewport_size({"width": 844, "height": 390})
        phone.wait_for_timeout(500)
        m = phone.locator(".capmenu").bounding_box()
        check(m["y"] >= 0 and m["x"] >= 0 and phone.evaluate("(() => { const e = document.querySelector('.capmenu'); return e.scrollHeight <= e.clientHeight + 1; })()"), f"and fits sideways ({m})")
        check(box(phone)["b"] < phone.locator(".vbar > input.range").first.bounding_box()["y"], "and the subtitle stays above the seek bar")
        phone.screenshot(path=str(OUT / "93-subs-phone-sideways.png"))

        # ---------- The TV page ----------
        ctx = b.new_context(viewport={"width": 1280, "height": 720})
        ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1'); localStorage.setItem('sbtv.subs', 'eng'); } catch (e) {}")
        tv = ctx.new_page()
        tv.on("pageerror", lambda e: errs.append(f"tv: {e}"))
        start = tv.request.post(base + "/api/tv/pair/start", data={"deviceName": "Den TV"}, headers={"X-SignalBox": "1"}).json()
        page.request.post(base + "/api/tvs/link", data={"code": start["code"]}, headers={"X-SignalBox": "1"})
        got = tv.request.post(base + "/api/tv/pair/poll", data={"pairId": start["pairId"], "poll": start["poll"]}, headers={"X-SignalBox": "1"}).json()
        me = {"token": got["token"], "mediaKey": got["mediaKey"]}
        tv.goto(base + "/tv/")
        saved = tv.evaluate("localStorage.getItem('sbtv')")
        tv.evaluate("(m) => localStorage.setItem('sbtv', JSON.stringify(m))", {**(json.loads(saved) if saved else {}), **me})
        tv.request.post(base + "/api/tv/welcome", data={}, headers={"X-SignalBox": "1", "Authorization": "Bearer " + me["token"]})
        tv.request.post(base + "/api/tv/avatar", data={"avatar": "fox"}, headers={"X-SignalBox": "1", "Authorization": "Bearer " + me["token"]})
        tv.reload()
        tv.wait_for_selector(".card.on", timeout=15000)
        tv.locator(".card", has_text="The Bear").first.click()
        tv.locator("[data-key=ep303]").click()
        tv.wait_for_selector(".details h1:has-text('Scallops')")
        tv.locator(".details [data-key=play]").last.click()
        wait_js(tv, "(() => { const v = document.querySelector('.player video'); return v && v.readyState >= 2; })()", 25000)
        at(tv, 3)
        wait_js(tv, "(() => { const i = document.querySelector('.capics img'); return !!i && i.complete && i.naturalWidth > 0; })()")
        check(True, "the TV page shows them, picked by language")
        tv.evaluate("document.querySelector('.osd').classList.add('off')")
        tv.wait_for_timeout(400)
        tv.screenshot(path=str(OUT / "94-subs-tv.png"))
        at(tv, 7)
        wait_js(tv, "!document.querySelector('.capics img')")
        tv.keyboard.press("ArrowUp")
        expect(tv.get_by_text("English · Picture")).to_be_visible()
        check(True, "and lists them under Up")
        b.close()
finally:
    proc.terminate()

check(not errs, f"no errors in the browser ({errs[:4]})")
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
