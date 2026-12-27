"""Browser check for theme music on show pages, on the web and on the TV page: when it plays, goes on and stops.

Run:  python3 tests/ui_theme.py [out-dir]
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []
# Every <audio> the page makes, so the ones that aren't on the page can be looked at too
SPY = """
  try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}
  window.heard = [];
  const Real = window.Audio;
  window.Audio = function (src) { const a = src ? new Real(src) : new Real(); window.heard.push(a); return a; };
"""
THEMES = "window.heard.filter((a) => !a.paused && /stream\\/theme/.test(a.src)).length"
SONGS = "window.heard.filter((a) => !a.paused && /music\\/stream/.test(a.src)).length"
MADE = "window.heard.length"


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def becomes(page, expr, want, what, ms=8000):
    for _ in range(ms // 100):
        if page.evaluate(expr) == want:
            break
        page.wait_for_timeout(100)
    check(page.evaluate(expr) == want, what)


def go(page, where):
    page.evaluate("(h) => { location.hash = h }", where)


def web(b, base):
    ctx = b.new_context(viewport={"width": 1280, "height": 800})
    ctx.route("https://**", lambda r: r.abort())
    ctx.add_init_script(SPY)
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    expect(page.locator("header .me")).to_be_visible()

    go(page, "#/show/10")
    becomes(page, THEMES, 1, "web: a show's page plays its theme")
    go(page, "#/show/10/season/4")
    expect(page.locator("h1")).to_have_text("Season 4")
    page.locator(".erow").first.click()
    expect(page.locator(".epage")).to_be_visible()
    page.wait_for_timeout(800)
    check(page.evaluate(THEMES) == 1, "web: it goes on in the show's season and episode")
    go(page, "#/show/10")
    expect(page.locator(".seasons")).to_be_visible()
    page.wait_for_timeout(800)
    check(page.evaluate(THEMES) == 1 and page.evaluate(MADE) == 1, "web: coming back to the show doesn't start it over")
    go(page, "#/watch/episode/301")
    becomes(page, THEMES, 0, "web: playing an episode stops it")
    go(page, "#/show/10")
    expect(page.locator(".seasons")).to_be_visible()
    page.wait_for_timeout(1500)
    check(page.evaluate(THEMES) == 0, "web: after watching, the show's page is quiet")
    go(page, "#/show/11")
    becomes(page, THEMES, 1, "web: another show plays its own")
    go(page, "#/library")
    becomes(page, THEMES, 0, "web: leaving the show stops it")

    # A song that's playing goes on, and the page keeps quiet
    go(page, "#/music")
    page.locator("a[href^='#/music/album/']").first.click()
    page.get_by_role("button", name="▶ Play").click()
    becomes(page, SONGS, 1, "web: a song plays")
    go(page, "#/show/10")
    expect(page.locator(".seasons")).to_be_visible()
    page.wait_for_timeout(1500)
    check(page.evaluate(THEMES) == 0 and page.evaluate(SONGS) == 1, "web: a song goes on playing, with no theme over it")
    page.evaluate("window.heard.forEach((a) => a.pause())")
    go(page, "#/show/11")
    becomes(page, THEMES, 1, "web: with the song paused, the theme plays")
    page.evaluate("window.heard.find((a) => /music\\/stream/.test(a.src)).play()")
    becomes(page, THEMES, 0, "web: pressing play on the song stops the theme")
    page.evaluate("window.heard.forEach((a) => a.pause())")

    go(page, "#/account")
    box = page.get_by_label(re.compile("Play theme music on show pages"))
    check(box.is_checked(), "web: it's on unless you turn it off")
    box.scroll_into_view_if_needed()
    page.screenshot(path=str(OUT / "theme-setting.png"))
    box.uncheck()
    expect(page.get_by_text("Saved. Your TVs follow it too.")).to_be_visible()
    go(page, "#/show/10")
    expect(page.locator(".seasons")).to_be_visible()
    page.wait_for_timeout(1500)
    check(page.evaluate(THEMES) == 0, "web: turned off, it's quiet")
    page.evaluate("fetch('/api/me/play', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ themeMusic: true }) })")
    state = ctx.storage_state()
    ctx.close()

    phone = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, storage_state=state)
    phone.route("https://**", lambda r: r.abort())
    phone.add_init_script(SPY)
    page = phone.new_page()
    page.goto(base + "/#/show/10")
    expect(page.locator(".seasons")).to_be_visible()
    page.wait_for_timeout(1500)
    check(page.evaluate(MADE) == 0, "phone: no theme, so nothing else you listen to stops")
    phone.close()
    check(not errs, f"web: no errors {errs[:3]}")


def tv(b, base):
    ctx = b.new_context(viewport={"width": 1280, "height": 720})
    ctx.route("https://**", lambda r: r.abort())
    ctx.add_init_script(SPY)
    api = ctx.request
    head = {"X-SignalBox": "1"}
    pair = api.post(base + "/api/tv/pair/start", data={"deviceName": "Den"}, headers=head).json()
    api.post(base + "/api/login", data={"username": "tanner", "password": "correct-horse-battery"}, headers=head)
    api.post(base + "/api/tvs/link", data={"code": pair["code"]}, headers=head)
    got = api.post(base + "/api/tv/pair/poll", data={"pairId": pair["pairId"], "poll": pair["poll"]}, headers=head).json()
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base + "/tv/")
    page.evaluate("(g) => localStorage.setItem('sbtv', JSON.stringify({ token: g.token, mediaKey: g.mediaKey }))", got)
    page.reload()
    page.get_by_text("pick your picture").wait_for()
    page.keyboard.press("Escape")  # skips the first-run questions
    page.wait_for_selector(".card.f")
    page.evaluate("[...document.querySelectorAll('.card.f')].find((c) => /The Bear|Severance/.test(c.textContent) && !/E\\d/.test(c.textContent)).click()")
    page.wait_for_selector(".details .seasons")
    becomes(page, THEMES, 1, "tv: a show's page plays its theme")
    page.evaluate("document.querySelector('.details .ep').click()")
    page.wait_for_selector(".ep-title")
    page.wait_for_timeout(500)
    check(page.evaluate(THEMES) == 1, "tv: it goes on in an episode's page")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1000)
    check(page.evaluate(THEMES) == 1 and page.evaluate(MADE) == 1, "tv: and back on the show, without starting over")
    page.evaluate("document.querySelector('.details [data-key=play]').click()")
    becomes(page, THEMES, 0, "tv: playing an episode stops it")
    page.wait_for_timeout(1000)
    page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    check(page.evaluate(THEMES) == 0, "tv: it's quiet after watching")
    check(not errs, f"tv: no errors {errs[:3]}")
    ctx.close()


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env={**os.environ, "SB_MOCK_THEMES": "1"})
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        web(b, base)
        tv(b, base)
        b.close()
finally:
    dev.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
