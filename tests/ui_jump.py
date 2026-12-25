"""Browser check for the boxes at the top of the dashboard: the ones about a card further down go straight to it on the first tap,
without the dashboard being drawn again, also while the cards above it are still filling in.

Run:  python3 tests/ui_jump.py
"""
import json
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
failures = []
SIZES = [("phone", 428, 926, True), ("tablet", 820, 1180, True), ("desktop", 1440, 900, False)]
# How far the card's top is from where it should stop: under the top bar, or as far as the page goes
OFF = """(id) => {
  const el = document.getElementById(id), s = document.scrollingElement;
  const want = Math.min(el.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(el).scrollMarginTop), s.scrollHeight - innerHeight);
  return Math.round(Math.abs(scrollY - want));
}"""
LAYOUT = """async (hidden) => {
  const r = await fetch('/api/me/dashboard', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ hidden, guide: 'hidden' }) });
  if (!r.ok) throw new Error(r.status);
}"""


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        state = None
        for name, w, hgt, touch in SIZES:
            ctx = browser.new_context(viewport={"width": w, "height": hgt}, has_touch=touch, is_mobile=touch, storage_state=state)
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            page = ctx.new_page()
            page.goto(base)
            if not state:
                page.fill("#user", "tanner")
                page.fill("#pw", "correct-horse-battery")
                page.get_by_role("button", name="Sign in").click()
                state = True
            page.wait_for_selector(".g > .card")
            page.evaluate(LAYOUT, [])
            state = ctx.storage_state()
            for label, card in (("Streaming now", "playing"), ("Listening", "books")):
                tile = page.locator(".tiles:not(.svc-tiles) > .tile", has_text=label)
                press = (lambda t: t.tap()) if touch else (lambda t: t.click())
                page.goto(base + "/#/library")
                page.goto(base + "/#/")
                page.wait_for_selector("#books .li")
                page.wait_for_timeout(1500)
                page.evaluate("() => { document.querySelector('.g').dataset.same = '1'; }")
                press(tile)
                page.wait_for_timeout(1500)
                check(page.evaluate("() => scrollY") > 0, f"{name}: {label} moves the page on the first tap")
                check(page.evaluate(OFF, card) <= 2, f"{name}: {label} stops at its card ({page.evaluate(OFF, card)} px off)")
                check(page.evaluate("() => document.querySelector('.g')?.dataset.same === '1'"), f"{name}: {label} doesn't draw the dashboard again")
                page.evaluate("() => scrollTo(0, 0)")
                page.wait_for_timeout(300)
                press(tile)
                page.wait_for_timeout(1500)
                check(page.evaluate(OFF, card) <= 2, f"{name}: {label} works a second time")
                # A card above that fills in late mustn't leave you in the wrong place
                page.evaluate("() => scrollTo(0, 0)")
                page.wait_for_timeout(300)
                press(tile)
                page.wait_for_timeout(700)
                page.evaluate("() => { const d = document.createElement('div'); d.id = 'late'; d.style.cssText = 'height:300px;grid-column:1/-1'; document.documentElement.style.overflowAnchor = 'none'; document.querySelector('.g').prepend(d); }")
                page.wait_for_timeout(800)
                check(page.evaluate(OFF, card) <= 2, f"{name}: {label} stays on its card when one above grows")
                # Your own scrolling always wins
                page.evaluate("() => scrollTo(0, 0)")
                press(tile)
                page.wait_for_timeout(100)
                page.mouse.move(w / 2, hgt / 2)
                page.mouse.wheel(0, -4000)
                page.wait_for_timeout(1500)
                check(page.evaluate(OFF, card) > 50, f"{name}: {label} lets go when you scroll")
            page.goto(base + "/#/library")
            page.goto(base + "/#/")
            page.wait_for_selector("#books .li")
            tile = page.locator(".tiles:not(.svc-tiles) > .tile", has_text="Listening")
            tile.click()
            page.wait_for_timeout(1200)
            page.locator("#books a", has_text="All books").click()
            page.wait_for_timeout(600)
            page.go_back()
            page.wait_for_selector("#books .li")
            page.wait_for_timeout(1500)
            check(page.evaluate("() => scrollY") > 0, f"{name}: Back from All books returns to the card")
            ctx.close()
        ctx = browser.new_context(viewport={"width": 428, "height": 926}, storage_state=state)
        page = ctx.new_page()
        page.goto(base)
        page.wait_for_selector(".g > .card")
        page.evaluate(LAYOUT, ["playing", "books"])
        page.reload()
        page.wait_for_selector(".g > .card")
        hrefs = page.evaluate("() => [...document.querySelectorAll('.tiles:not(.svc-tiles) > .tile')].map((t) => t.getAttribute('href'))")
        check("#playing" not in hrefs and "#books" not in hrefs and "#/books" in hrefs, f"hidden cards: no box points at one ({hrefs})")
        ctx.close()
        browser.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failures")
raise SystemExit(1 if failures else 0)
