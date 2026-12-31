"""Browser check for the sleep timer: the web player (also on a phone and while watching together) and the TV page.

Run:  python3 tests/ui_sleep.py [out-dir]
Moves the page's clock ahead instead of waiting.
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []
GREY = b'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="#343c4a"/></svg>'
CLOCK = "(() => { const real = Date.now.bind(Date); window.__ahead = 0; Date.now = () => real() + window.__ahead; try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {} })()"
V = "(() => { const v = document.querySelector('.watch video, .player video'); return v ? { t: v.currentTime, paused: v.paused, vol: v.volume } : { t: 0, paused: true, vol: 0 }; })()"


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what, flush=True)
    if not cond:
        failures.append(what)


def until(page, fn, what, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        if fn():
            check(True, what)
            return True
        page.wait_for_timeout(100)
    check(False, what)
    return False


def v(page):
    return page.evaluate(V)


def ahead(page, minutes):
    page.evaluate("(m) => { window.__ahead += m * 60000; }", minutes)


def jump(page, t):
    page.evaluate("(t) => { document.querySelector('.watch video, .player video').currentTime = t; }", t)


def new_page(b, **kw):
    ctx = b.new_context(**kw)
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/svg+xml", body=GREY))
    ctx.add_init_script(CLOCK)
    page = ctx.new_page()
    page.errs = []
    page.on("pageerror", lambda e: page.errs.append(f"{e} {(e.stack or '')[:300]}"))
    return page


def sign_in(page, base, user="tanner", pw="correct-horse-battery"):
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_role("link", name="Library", exact=True).first).to_be_visible()


def pick(page, name):
    page.mouse.move(200, 200)
    page.mouse.move(210, 210)
    page.locator(".vbtn.zz").click()
    page.get_by_role("menuitem", name=name).click()


def card(page):
    c = page.locator(".upnext")
    return c.inner_text() if c.count() else ""


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_LONG="1"))
base = json.loads(proc.stdout.readline())["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        p = new_page(b, viewport={"width": 1280, "height": 720})
        sign_in(p, base)
        p.goto(base + "/#/watch/episode/401?from=0")
        until(p, lambda: v(p)["t"] > 0.5, "an episode plays")
        p.locator(".vbtn.zz").click()
        p.screenshot(path=str(OUT / "sleep-menu.png"))
        p.wait_for_timeout(4000)
        check(p.locator(".zzmenu").is_visible(), "the menu stays open")
        p.keyboard.press("Escape")
        p.wait_for_timeout(250)  # it fades out
        check(not p.locator(".zzmenu").is_visible() and "/watch/" in p.url, "Escape closes only the menu")
        pick(p, "30 minutes")
        until(p, lambda: "30 min" in p.locator(".vbtn.zz").inner_text(), "the button says how long", 3)
        p.screenshot(path=str(OUT / "sleep-on.png"))
        ahead(p, 29.2)
        until(p, lambda: p.get_by_text("Stopping in a minute").count() > 0, "it says so a minute ahead", 3)
        p.wait_for_timeout(600)
        p.screenshot(path=str(OUT / "sleep-soon.png"))
        p.get_by_role("button", name="15 more minutes").click()
        check(p.get_by_text("Stopping in a minute").count() == 0, "15 more minutes takes the note away")
        ahead(p, 1)
        p.wait_for_timeout(800)
        check(not v(p)["paused"], "15 more minutes keeps it going")
        ahead(p, 14.7)
        until(p, lambda: v(p)["vol"] < 0.9, "the sound fades", 12)
        until(p, lambda: v(p)["paused"], "it pauses", 12)
        until(p, lambda: "Paused at" in card(p) and v(p)["vol"] == 1, "the card says so, and the sound is back", 3)
        p.screenshot(path=str(OUT / "sleep-paused.png"))
        p.get_by_role("button", name="Keep watching").click()
        until(p, lambda: not v(p)["paused"] and not card(p), "Keep watching goes on", 5)
        # Paused by hand while the time runs out
        pick(p, "15 minutes")
        p.keyboard.press("k")
        ahead(p, 16)
        p.wait_for_timeout(800)
        p.keyboard.press("k")
        p.wait_for_timeout(1000)
        check(not v(p)["paused"] and not card(p), "a timer that ran out while it was paused doesn't stop it later")
        # The time goes along to the next episode
        pick(p, "45 minutes")
        jump(p, 112)
        until(p, lambda: "Up next" in card(p) or "UP NEXT" in card(p).upper(), "Up next comes with a time set", 15)
        until(p, lambda: "/episode/402" in p.url and v(p)["t"] > 0.5, "the next episode plays", 30)
        check("45 min" in p.locator(".vbtn.zz").inner_text(), "and the timer runs on")
        ahead(p, 46)
        until(p, lambda: "Paused at" in card(p) and v(p)["paused"], "and stops that one", 5)
        p.get_by_role("button", name="Keep watching").click()
        # The time runs out during the countdown
        pick(p, "15 minutes")
        jump(p, 112)
        until(p, lambda: "UP NEXT" in card(p).upper(), "Up next counts down", 40)
        ahead(p, 16)
        until(p, lambda: "Paused at" in card(p), "running out then stops the countdown", 3)
        p.wait_for_timeout(16000)
        check("/episode/402" in p.url, "and it stays there")
        p.get_by_role("button", name="Keep watching").click()
        until(p, lambda: "UP NEXT" in card(p).upper(), "Keep watching brings Up next back", 5)
        pick(p, "After this episode")
        until(p, lambda: not card(p), "After this episode takes the countdown away", 3)
        jump(p, 160)
        until(p, lambda: "Stopped after this episode" in card(p), "it stops at the end", 15)
        p.screenshot(path=str(OUT / "sleep-ended.png"))
        p.wait_for_timeout(7000)
        check("/episode/402" in p.url, "nothing plays after it")
        p.get_by_role("button", name="Play the next one").click()
        until(p, lambda: "/episode/403" in p.url and v(p)["t"] > 0.5, "Play the next one does", 10)
        check("on" not in p.locator(".vbtn.zz").get_attribute("class").split(), "with the timer off")
        pick(p, "After this episode")
        p.locator(".vtop a").click()
        p.wait_for_timeout(800)
        p.goto(base + "/#/watch/movie/2?from=0")
        until(p, lambda: v(p)["t"] > 0.3, "a movie plays")
        check("on" not in p.locator(".vbtn.zz").get_attribute("class").split(), "leaving forgets After this episode")
        check(not p.errs, f"no errors on the web {p.errs[:3]}")

        # A phone
        m = new_page(b, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        sign_in(m, base)
        m.goto(base + "/#/watch/episode/401?from=0")
        until(m, lambda: v(m)["t"] > 0.5, "phone: it plays")
        m.evaluate("document.querySelector('.watch').classList.remove('idle')")
        m.locator(".vbtn.zz").click()
        m.wait_for_timeout(300)
        box = m.locator(".zzmenu").bounding_box()
        check(box["x"] >= 0 and box["x"] + box["width"] <= 390 and box["y"] >= 0 and box["y"] + box["height"] <= 844, f"phone: the menu fits {box}")
        m.screenshot(path=str(OUT / "sleep-phone.png"))
        m.get_by_role("menuitem", name="60 minutes").click()
        m.wait_for_timeout(400)
        m.screenshot(path=str(OUT / "sleep-phone-on.png"))
        check(m.evaluate("document.documentElement.scrollWidth") <= 390, "phone: nothing sticks out")
        m.close()

        # Watching together: only the one with the timer stops
        q = new_page(b, viewport={"width": 1280, "height": 720})
        sign_in(q, base, "mom", "mom-password-1")
        code = p.evaluate("""async () => (await (await fetch('/api/together', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ kind: 'episode', id: 401 }) })).json()).code""")
        for x in (p, q):
            x.goto(base + f"/#/watch/episode/401?together={code}")
        p.wait_for_timeout(2500)
        if not p.locator(".tgpanel").is_visible():
            p.locator(".tgbtn").click()
        until(p, lambda: p.locator(".tgpanel li").count() >= 2, "together: both are in")
        p.get_by_role("button", name="Start", exact=True).click()
        until(p, lambda: v(p)["t"] > 1 and v(q)["t"] > 1, "together: both play")
        pick(p, "15 minutes")
        ahead(p, 16)
        until(p, lambda: v(p)["paused"] and "Paused at" in card(p), "together: it stops for the one with the timer", 5)
        t = v(q)["t"]
        q.wait_for_timeout(3000)
        check(v(q)["t"] > t + 1.5, "together: the other one goes on")
        p.get_by_role("button", name="Keep watching").click()
        until(p, lambda: not v(p)["paused"], "together: Keep watching goes on alone", 5)
        # After this episode: the others go on, this one stays
        code = p.evaluate("""async () => (await (await fetch('/api/together', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ kind: 'episode', id: 401 }) })).json()).code""")
        for x in (p, q):
            x.goto(base + "/#/library")
            x.wait_for_timeout(500)
            x.goto(base + f"/#/watch/episode/401?together={code}")
        p.wait_for_timeout(2500)
        if not p.locator(".tgpanel").is_visible():
            p.locator(".tgbtn").click()
        until(p, lambda: p.locator(".tgpanel li").count() >= 2, "together: both are in again")
        p.get_by_role("button", name="Start", exact=True).click()
        until(p, lambda: v(p)["t"] > 1 and v(q)["t"] > 1, "together: both play again")
        pick(p, "After this episode")
        q.mouse.move(300, 300)
        q.evaluate("() => { const s = document.querySelector('.watch .vbar input.range'); s.value = String(Math.round(1000 * 115 / 166)); s.dispatchEvent(new Event('change')); }")
        until(q, lambda: "/episode/402" in q.url, "together: the other one goes to the next episode", 40)
        p.wait_for_timeout(1500)
        check("/episode/401" in p.url and not v(p)["paused"], f"together: this one stays for the credits {v(p)}")
        until(p, lambda: "Stopped after this episode" in card(p), "together: and stops at the end", 60)
        check(not p.errs and not q.errs, f"no errors together {p.errs[:3]} {q.errs[:3]}")

        for x in (p, q):
            x.goto(base + "/#/library")
        p.wait_for_timeout(1500)

        # The TV page
        tv = new_page(b, viewport={"width": 1280, "height": 720})
        got = tv.request.post(base + "/api/tv/pair/start", data={"deviceName": "Bedroom TV"}, headers={"X-SignalBox": "1"}).json()
        p.request.post(base + "/api/tvs/link", data={"code": got["code"]}, headers={"X-SignalBox": "1"})
        tok = tv.request.post(base + "/api/tv/pair/poll", data={"pairId": got["pairId"], "poll": got["poll"]}, headers={"X-SignalBox": "1"}).json()
        tv.request.post(base + "/api/tv/progress", data={"key": "episode:401", "pos": 40, "dur": 166}, headers={"Authorization": "Bearer " + tok["token"], "X-SignalBox": "1"})
        tv.goto(base + "/tv/")
        tv.evaluate("(t) => localStorage.setItem('sbtv', JSON.stringify(t))", tok)
        tv.reload()
        tv.wait_for_timeout(2500)
        if tv.locator(".welcome, .wface").count():
            tv.keyboard.press("Escape")
        tv.wait_for_timeout(500)
        tv.keyboard.press("Enter")  # Severance, first in Continue watching
        tv.wait_for_timeout(1500)
        tv.screenshot(path=str(OUT / "sleep-tv-page.png"))
        tv.keyboard.press("Enter")
        until(tv, lambda: v(tv)["t"] > 0.5, "tv: it plays")
        tv.keyboard.press("ArrowDown")
        tv.wait_for_timeout(400)
        tv.screenshot(path=str(OUT / "sleep-tv-menu.png"))
        tv.keyboard.press("Enter")
        tv.wait_for_timeout(500)
        tv.screenshot(path=str(OUT / "sleep-tv-on.png"))
        check("stops in 15 min" in tv.locator(".osd .hint").text_content(), "tv: the hint says how long")
        ahead(tv, 16)
        until(tv, lambda: v(tv)["paused"] and "Paused at" in card(tv), "tv: it pauses", 5)
        tv.wait_for_timeout(500)
        tv.screenshot(path=str(OUT / "sleep-tv-paused.png"))
        tv.keyboard.press("Enter")
        until(tv, lambda: not v(tv)["paused"] and not card(tv), "tv: OK keeps watching", 5)
        tv.keyboard.press("ArrowDown")
        tv.wait_for_timeout(300)
        for _ in range(5):
            tv.keyboard.press("ArrowDown")
        tv.keyboard.press("Enter")
        tv.wait_for_timeout(300)
        jump(tv, 160)
        until(tv, lambda: "Stopped after this episode" in card(tv), "tv: it stops after the episode", 15)
        tv.wait_for_timeout(7000)
        tv.screenshot(path=str(OUT / "sleep-tv-ended.png"))
        check("Stopped after" in card(tv), "tv: nothing plays after it")
        tv.keyboard.press("Enter")
        until(tv, lambda: 0.5 < v(tv)["t"] < 30 and not v(tv)["paused"], "tv: OK plays the next one", 10)
        tv.keyboard.press("ArrowDown")
        tv.wait_for_timeout(300)
        tv.keyboard.press("Enter")
        jump(tv, 150)
        until(tv, lambda: "UP NEXT" in card(tv).upper(), "tv: Up next still comes with a time set", 30)
        until(tv, lambda: 0.5 < v(tv)["t"] < 30, "tv: and the next one plays", 30)
        ahead(tv, 16)
        until(tv, lambda: v(tv)["paused"] and "Paused at" in card(tv), "tv: and the timer stops that one", 5)
        check(not tv.errs, f"no errors on the TV page {tv.errs[:3]}")
finally:
    proc.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
