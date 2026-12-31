"""Browser check for the moving profile pictures: they move when you point at, reach or pick one, once, and end on the still picture.

Run:  python3 tests/ui_faces.py [out-dir]
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []
IDS = "robot ghost cat bear fox owl alien rocket planet star bolt headphones popcorn gamepad crown leaf".split()


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def moving(page, sel):
    return page.evaluate("(s) => { const i = document.querySelector(s); return !!i && i.src.startsWith('data:image/svg') }", sel)


def frames(page, sel, n=6, gap=250):
    """How many different pictures it shows while it moves"""
    seen = set()
    for _ in range(n):
        seen.add(page.locator(sel).first.screenshot())
        page.wait_for_timeout(gap)
    return len(seen)


def open_web(b, base, **more):
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, **more)
    ctx.route("https://**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    page.set_default_timeout(8000)
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    expect(page.locator("header .me")).to_be_visible()
    errs.clear()  # "Please sign in" before that
    page.evaluate("() => { location.hash = '#/account?go=picture' }")
    expect(page.locator("#my-picture .pic-pick[data-pic=fox]")).to_be_visible()
    page.wait_for_timeout(1200)
    return ctx, page, errs


def web(b, base):
    ctx, page, errs = open_web(b, base)
    check(page.evaluate("document.querySelectorAll('img[src^=\"data:image/svg\"]').length") == 0, "web: nothing moves by itself")
    fox = "#my-picture .pic-pick[data-pic=fox] img"
    page.locator(fox).scroll_into_view_if_needed()
    page.locator("#my-picture h2").hover()
    page.wait_for_timeout(300)
    before = page.locator(fox).screenshot()
    page.locator(fox).hover()
    page.wait_for_timeout(200)
    check(moving(page, fox), "web: pointing at a picture starts it")
    check(frames(page, fox) >= 4, "web: and it really moves")
    page.wait_for_timeout(2200)
    check(page.get_attribute(fox, "src") == "/avatars/fox.svg", "web: after one time it's the still picture again")
    check(page.locator(fox).screenshot() == before, "web: exactly as it was")
    page.locator("#my-picture h2").hover()
    page.locator(fox).hover()
    page.wait_for_timeout(200)
    check(moving(page, fox) and frames(page, fox) >= 4, "web: pointing at it again plays it from the start again")
    page.wait_for_timeout(2500)
    page.locator(fox).click()
    expect(page.locator("#my-picture .pic-pick[data-pic=fox]")).to_have_attribute("aria-pressed", "true")
    page.wait_for_timeout(300)
    check(moving(page, "header .me img") and moving(page, ".acct-top img") and moving(page, fox), "web: a picture you pick moves there and in the header")
    page.wait_for_timeout(2800)
    check(page.get_attribute("header .me img", "src") == "/avatars/fox.svg", "web: the header's is still again")
    page.get_by_role("button", name="Teal background").click()
    page.wait_for_timeout(500)
    cat = "#my-picture .pic-pick[data-pic=cat] img"
    page.locator(cat).hover()
    page.wait_for_timeout(200)
    check(moving(page, cat) and "url(%23gcat)%22%2F" not in page.get_attribute(cat, "src"), "web: on a picked colour only the drawing moves")
    page.wait_for_timeout(1000)
    page.screenshot(path=str(OUT / "faces-web.png"))
    page.locator("#my-picture h2").hover()
    page.wait_for_timeout(2500)
    page.keyboard.press("Tab")
    page.locator("#my-picture .pic-pick[data-pic=owl]").focus()
    page.wait_for_timeout(300)
    check(moving(page, "#my-picture .pic-pick[data-pic=owl] img"), "web: reaching one with the keyboard starts it too")
    check(not errs, f"web: no errors {errs[:3]}")
    ctx.close()
    ctx, page, errs = open_web(b, base, reduced_motion="reduce")
    page.locator(cat).hover()
    page.wait_for_timeout(500)
    check(not moving(page, cat), "web: with less motion asked for, it stays still")
    ctx.close()


def drawings(b, base):
    page = b.new_page(viewport={"width": 1100, "height": 300})
    page.goto(base + "/healthz")
    bad = page.evaluate("""async (ids) => {
      const bad = [];
      for (const id of ids) for (const f of [`${id}.svg`, `line/${id}.svg`, `${id}.png`]) {
        const i = new Image(); i.src = '/avatars/move/' + f;
        try { await i.decode(); } catch { bad.push(f); }
        if (f.endsWith('.png') && (i.naturalWidth !== 1080 || i.naturalHeight !== 1080)) bad.push(f + ' size');
      }
      for (const id of ids) { const i = new Image(); i.src = `/avatars/back/${id}.png`; try { await i.decode(); } catch { bad.push('back ' + id); } }
      return bad;
    }""", IDS)
    check(not bad, f"all 16 pictures have their moving drawings {bad}")
    page.close()


def tv(b, base):
    ctx = b.new_context(viewport={"width": 1920, "height": 1080})
    ctx.route("https://**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    p = ctx.new_page()
    p.set_default_timeout(8000)
    errs = []
    p.on("pageerror", lambda e: errs.append(str(e)))
    p.goto(base + "/tv/")
    p.wait_for_selector(".code")
    p.wait_for_timeout(500)
    p.keyboard.press("Enter")
    p.wait_for_selector("#tv-user")
    for text in ("tanner", "correct-horse-battery"):
        p.keyboard.type(text)
        p.keyboard.press("Enter")
        p.wait_for_timeout(300)
    p.wait_for_selector(".welcome .pic-pick.on")
    on = ".pic-pick.on .avf img"
    p.wait_for_timeout(700)
    check(moving(p, on) and frames(p, on) >= 4, "TV: the highlighted picture moves")
    p.keyboard.press("ArrowRight")
    p.wait_for_timeout(100)
    p.keyboard.press("ArrowRight")
    p.wait_for_timeout(700)
    check(moving(p, on), "TV: and so does the next one you stop on")
    check(not moving(p, ".pic-pick[data-pic=ghost] img"), "TV: but not one you only pass")
    p.screenshot(path=str(OUT / "faces-tv.png"))
    p.wait_for_timeout(3000)
    check(p.evaluate("document.querySelectorAll('.pics img[src^=\"data:\"]').length") == 0, "TV: it moves once, then they're all still")
    check(not errs, f"TV: no errors {errs[:3]}")
    ctx.close()


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        drawings(b, base)
        tv(b, base)  # first: it needs someone without a picture
        web(b, base)
        b.close()
finally:
    dev.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
