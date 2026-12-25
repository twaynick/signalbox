"""Browser check for categories, on the web app and the TV web app.

Run:  python3 tests/ui_categories.py [out-dir]      (TV_OLD=1: the TV part as an older TV draws it)
"""
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests" / "roku"))
from drive import art_png  # noqa: E402

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_ART="1"))
base = json.loads(proc.stdout.readline())["base"]
cookie = ""


def call(path, body=None, **headers):
    r = urllib.request.urlopen(urllib.request.Request(base + path, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", "X-SignalBox": "1", **headers}))
    return json.loads(r.read()), (r.headers.get("Set-Cookie") or "").split(";")[0]


errs = []


def watch(page):
    page.on("console", lambda m: errs.append(f"console: {m.text}") if m.type == "error" else None)
    page.on("response", lambda r: errs.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    return page


def web(b):
    def context(w, h, **more):
        ctx = b.new_context(viewport={"width": w, "height": h}, **more)
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        ctx.set_default_timeout(8000)
        ctx.add_cookies([{"name": cookie.split("=")[0], "value": cookie.split("=", 1)[1], "url": base}])
        return watch(ctx.new_page())

    p = context(1440, 900)
    phone = context(390, 797, device_scale_factor=2, is_mobile=True, has_touch=True)

    def shot(name, page=p):
        page.wait_for_timeout(700)
        page.screenshot(path=str(OUT / f"{name}.png"))

    p.goto(f"{base}/#/library?tab=categories")
    tile = p.locator(".pgrid .pcard")
    christmas = tile.filter(has_text="Christmas")
    expect(christmas).to_contain_text("4 movies · 1 show")
    names = p.locator(".pgrid .pcard .t").all_inner_texts()
    check("Science fiction" in names and "Halloween" in names, f"genres and the others together ({names})")
    check(p.locator("select[aria-label=Sort]").is_hidden() and p.locator("select[aria-label=Category]").is_hidden(), "nothing to sort or filter here")
    shot("120-categories")
    phone.goto(f"{base}/#/library?tab=categories")
    phone.wait_for_selector(".pgrid .pcard")
    shot("121-phone-categories", phone)
    christmas.click()
    expect(p.get_by_role("heading", name="Christmas", level=1)).to_be_visible()
    expect(tile).to_have_count(5)
    expect(p.locator("select[aria-label=Category]")).to_have_value("christmas")
    shot("122-christmas")
    p.get_by_role("button", name="Shows").click()
    expect(tile).to_have_count(1)
    check("cat=christmas" in p.url and "tab=shows" in p.url, "the address keeps both")
    p.reload()
    expect(tile).to_have_count(1)
    p.get_by_role("button", name="Movies").click()
    expect(tile).to_have_count(4)
    p.locator("select[aria-label=Category]").select_option("family")
    expect(p.get_by_role("heading", name="Family", level=1)).to_be_visible()
    p.locator("select[aria-label=Category]").select_option("")
    expect(p.get_by_role("heading", name="Library", level=1)).to_be_visible()
    check("cat=" not in p.url, "back to everything")
    phone.goto(f"{base}/#/library?cat=christmas")
    phone.wait_for_selector(".pgrid .pcard")
    shot("123-phone-christmas", phone)
    phone.get_by_role("button", name="Categories").click()
    phone.get_by_role("button", name="All", exact=True).click()
    expect(phone.get_by_role("heading", name="Library", level=1)).to_be_visible()
    check("cat=" not in phone.url, "on a phone, the Categories tab is the way out of one")
    check(phone.evaluate("document.documentElement.scrollWidth <= innerWidth"), "it fits a phone")

    p.goto(f"{base}/#/search?q=christmas%20movies")
    sec = p.locator("section[aria-label=Categories] .pcard")
    expect(sec).to_have_count(1)
    shot("124-search")
    sec.click()
    expect(tile).to_have_count(5)
    tile.filter(has_text="Paper Lanterns").click()
    link = p.locator(".catlinks a", has_text="Christmas")
    expect(link).to_be_visible()
    shot("125-movie")
    link.click()
    expect(tile).to_have_count(5)
    p.go_back()
    expect(link).to_be_visible()


def tv(b):
    def link(name):
        s, _ = call("/api/tv/pair/start", {"deviceName": name})
        call("/api/tvs/link", {"code": s["code"], "shared": False}, Cookie=cookie)
        return call("/api/tv/pair/poll", {"pairId": s["pairId"], "poll": s["poll"]})[0]

    t = link("Bedroom TV")
    auth = {"Authorization": f"Bearer {t['token']}"}
    call("/api/tv/welcome", {}, **auth)
    call("/api/tv/avatar", {"avatar": "fox"}, **auth)
    # The web part watched some of these, and Play starts at the first one that's left
    for key in ("movie:2", "episode:403"):
        kind, id = key.split(":")
        call("/api/tv/progress/mark", {"kind": kind, "id": int(id), "watched": False}, **auth)
    ctx = b.new_context(viewport={"width": 1280, "height": 720})
    ctx.set_default_timeout(8000)
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    ctx.add_init_script(f"localStorage.setItem('sbtv', {json.dumps(json.dumps({x: t[x] for x in ('token', 'mediaKey', 'shared', 'name')}))})")
    p = watch(ctx.new_page())
    scr = "[...document.querySelectorAll('#stage > .screen')].filter((s) => !s.hidden).pop()"

    def wait_js(expr, ms=10000):
        """Polls (wait_for_function would need eval, which the CSP blocks)."""
        for _ in range(ms // 100):
            if p.evaluate(expr):
                return
            p.wait_for_timeout(100)
        raise AssertionError(f"timed out waiting for: {expr}")

    def k(key, n=1):
        for _ in range(n):
            p.keyboard.press(key)
            p.wait_for_timeout(150)

    def shot(name):
        p.wait_for_timeout(700)
        p.screenshot(path=str(OUT / f"{name}.png"))

    def on():
        return p.evaluate("(document.querySelector('.dialog .on') || [...document.querySelectorAll('.on')].filter((e) => e.offsetParent).pop() || document.body).textContent")

    def press(label, key="ArrowRight", most=12):
        """Moves until this is highlighted, then OK"""
        for _ in range(most):
            if label in on():
                k("Enter")
                return
            k(key)
        raise AssertionError(f"never got to {label} (on {on()!r})")

    def heads(sel):
        return p.evaluate(f"[...{scr}.querySelectorAll('{sel}')].map((x) => x.textContent)")

    p.goto(base + "/tv/" + ("?oldtv=1" if os.environ.get("TV_OLD") else ""))
    p.wait_for_selector(".rail .ri")
    p.wait_for_selector(".on")

    def library(label):
        for _ in range(12):
            if p.evaluate("!!document.querySelector('.rail .on')"):
                break
            k("ArrowLeft")
        k("ArrowUp", 8)
        press("Library", "ArrowDown")
        wait_js("document.querySelectorAll('.grid .card').length > 3")
        for _ in range(6):
            if p.evaluate("!!document.querySelector('.head .tabs .on')"):
                break
            k("ArrowUp")
        press(label)
        p.wait_for_timeout(500)

    library("Categories")
    wait_js("document.querySelectorAll('.grid .card').length > 5")
    check("Christmas" in heads(".grid .t"), "Library > Categories")
    shot("130-tv-categories")
    k("ArrowDown")
    for _ in range(6):  # December: it comes first (in another month, look for it with the mouse)
        if "Christmas" in on():
            break
        k("ArrowLeft")
    if "Christmas" in on():
        k("Enter")
    else:
        p.locator(".grid .card", has_text="Christmas").click()
    wait_js(f"{scr}.querySelectorAll('.catpage .card').length === 5")
    p.wait_for_timeout(400)
    check(p.evaluate("!!document.querySelector('.catpage .card.on')"), f"it opens on the first poster ({on()})")
    shot("131-tv-christmas")
    k("ArrowUp")
    press("Shows")
    wait_js(f"{scr}.querySelectorAll('.catpage .card').length === 1")
    k("ArrowDown")
    k("Enter")
    wait_js(f"{scr}.querySelector('.details')")
    k("Escape")
    check("The Bear" in on(), "back from a title to its place")
    k("Escape")
    check("Christmas" in on(), "and back to the categories")

    k("Escape")
    k("ArrowUp", 8)
    press("Search", "ArrowDown")
    p.wait_for_selector("#tv-search")
    p.fill("#tv-search", "christmas")
    wait_js("document.querySelector('.rows .row h2') && document.querySelector('.rows .row h2').textContent === 'Categories'")
    shot("132-tv-search")
    p.locator(".rows .card").first.click()
    wait_js(f"{scr}.querySelectorAll('.catpage .card').length === 5")
    check(True, "Search opens the category")


try:
    _, cookie = call("/api/login", {"username": "tanner", "password": "correct-horse-battery"})
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        if not os.environ.get("TV_OLD") and not os.environ.get("TV_ONLY"):  # the web app is the same either way
            web(b)
            check(not errs, f"no errors on the web pages ({errs[:5]})")
        del errs[:]
        tv(b)
        check(not errs, f"no errors on the TV pages ({errs[:5]})")
        b.close()
finally:
    proc.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
