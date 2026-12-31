"""Browser check for links to one card (#/?card=books): what needs you at the top of the dashboard, the bell and phone notifications use
them. The page opens on the right tab and stops at the card, also while the cards above it are still filling in.

Run:  python3 tests/ui_jump.py
"""
import json
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
failures = []
SIZES = [("phone", 428, 926, True), ("tablet", 820, 1180, True), ("desktop", 1440, 900, False)]
# How far the card's top is from where it should stop: under the tabs, or as far as the page goes
OFF = """(id) => {
  const el = document.getElementById(id), s = document.scrollingElement;
  const want = Math.min(el.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(el).scrollMarginTop), s.scrollHeight - innerHeight);
  return Math.round(Math.abs(scrollY - want));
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
            page.wait_for_selector(".g > .card")
            state = ctx.storage_state()
            for card in ("uptime", "books"):
                for where in ("#/library", "#/"):
                    page.goto(f"{base}/{where}")
                    page.wait_for_timeout(900)
                    page.goto(f"{base}/#/?card={card}")
                    page.wait_for_timeout(2600)
                    check(page.evaluate("() => scrollY") > 0 and page.evaluate(OFF, card) <= 2, f"{name}: {card} from {where} stops at its card ({page.evaluate(OFF, card)} px off)")
                    check(page.evaluate("location.hash") == "#/", f"{name}: the address is the dashboard's again")
                # A card above that fills in late mustn't leave you in the wrong place
                page.goto(base + "/#/library")
                page.wait_for_timeout(500)
                page.goto(f"{base}/#/?card={card}")
                page.wait_for_timeout(700)
                page.evaluate("() => { const d = document.createElement('div'); d.id = 'late'; d.style.cssText = 'height:300px;grid-column:1/-1'; document.documentElement.style.overflowAnchor = 'none'; document.querySelector('.g').prepend(d); }")
                page.wait_for_timeout(1900)
                check(page.evaluate(OFF, card) <= 2, f"{name}: {card} stays on its card when one above grows")
                # Your own scrolling always wins
                page.goto(base + "/#/library")
                page.wait_for_timeout(500)
                page.goto(f"{base}/#/?card={card}")
                page.wait_for_selector(f"#{card}")
                page.wait_for_timeout(400)
                page.mouse.move(w / 2, hgt / 2)
                page.mouse.wheel(0, -9000)
                page.wait_for_timeout(1500)
                check(page.evaluate(OFF, card) > 50, f"{name}: {card} lets go when you scroll")
            page.goto(base + "/#/library")
            page.goto(base + "/#/?card=books")
            page.wait_for_selector("#books .li")
            page.wait_for_timeout(2600)
            page.locator("#books a", has_text="All books").click()
            page.wait_for_timeout(600)
            page.go_back()
            page.wait_for_selector("#books .li")
            page.wait_for_timeout(1500)
            check(page.evaluate("() => scrollY") > 0, f"{name}: Back from All books returns to the card")
            page.goto(base + "/#/?card=nothing-like-it")
            page.wait_for_selector(".g > .card")
            check(page.evaluate("location.hash") == "#/", f"{name}: a card that isn't there just opens the dashboard")
            ctx.close()
        browser.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failures")
raise SystemExit(1 if failures else 0)
