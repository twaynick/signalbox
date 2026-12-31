"""Browser check for the dashboard's layout: the same rows of cards on a wide monitor, an upright one and a tablet, with nothing
sticking out of a card, and the menu on one line where it should be.

Run:  python3 tests/ui_layout.py [out-dir]
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []

SIZES = [(1440, 900), (1280, 900), (1077, 1695), (1024, 768), (820, 1180), (744, 1133)]
# Every card a third is the tightest fit; "mix" has every size next to each other
LAYOUTS = {"auto": None, "thirds": ["third"], "mix": ["wide", "third", "half", "half", "third", "third", "third"]}

SAVE = """async (sizes) => {
  const cards = {};
  [...document.querySelectorAll('.g > section.card')].map((e) => e.dataset.card).filter((k) => k !== 'continue-watching').forEach((k, i) => { if (sizes) cards[k] = { size: sizes[i % sizes.length] }; });
  const r = await fetch('/api/me/dashboard', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ cards, guide: 'hidden' }) });
  if (!r.ok) throw new Error(r.status);
}"""
ROWS = """() => {
  const rows = {};
  for (const e of document.querySelectorAll('.g > section.card')) { const b = e.getBoundingClientRect(); if (b.width) (rows[Math.round(b.top + scrollY)] ??= []).push(e.dataset.card); }
  return Object.values(rows).map((r) => r.join(' | '));
}"""
# Anything past the card's padding that isn't in a box that clips or slides (rows that light up reach 10 px past the text)
OVER = """() => {
  const out = [];
  for (const card of document.querySelectorAll('.g > section.card')) {
    const edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
    for (const e of card.querySelectorAll('.card-head *, .card-in *')) {
      const b = e.getBoundingClientRect();
      if (!b.width || e.closest('svg, .hrow') || b.right <= edge + 1 || e.matches('.linky') && b.right <= edge + 11) continue;
      let p = e.parentElement;
      while (p !== card && (p.matches('.card-scroll') || getComputedStyle(p).overflowX === 'visible')) p = p.parentElement;
      if (p === card) out.push(`${card.dataset.card}: ${e.className || e.tagName} +${Math.round(b.right - edge)}`);
    }
  }
  return out;
}"""


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        ctx = pw.chromium.launch().new_context(viewport={"width": 1440, "height": 900})
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        page = ctx.new_page()
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        page.wait_for_selector(".g > .card")
        page.wait_for_timeout(1500)
        for layout, sizes in LAYOUTS.items():
            page.evaluate(SAVE, sizes)
            want = None
            for w, hgt in SIZES:
                page.set_viewport_size({"width": w, "height": hgt})
                page.reload()
                page.wait_for_selector(".g > .card")
                page.wait_for_timeout(2500)
                rows, name = page.evaluate(ROWS), f"{layout}, {w} wide"
                want = want or rows
                check(rows == want, f"{name}: the same {len(want)} rows as on a wide monitor")
                over = page.evaluate(OVER)
                check(not over, f"{name}: nothing sticks out of a card {over[:6] or ''}")
                check(page.evaluate("document.scrollingElement.scrollWidth <= innerWidth + 1"), f"{name}: no sideways scroll")
                if w >= 1000:
                    check(page.locator(".top").bounding_box()["height"] < 70, f"{name}: the menu is on one line")
                check(page.evaluate("new Set([...document.querySelectorAll('.dash > .tiles > .tile')].map((e) => e.offsetTop)).size") == 1, f"{name}: the numbers are on one row")
                page.screenshot(path=str(OUT / f"layout-{layout}-{w}.png"), full_page=True)
        # Pulling a card's edge on a tablet snaps to the size under the pointer
        page.evaluate(SAVE, ["third"])
        page.set_viewport_size({"width": 820, "height": 1180})
        page.reload()
        page.get_by_role("button", name="Edit layout").click()
        page.wait_for_selector(".g.editing .ce-size")
        page.wait_for_timeout(1000)
        card = page.locator(".g > .card[data-card=library]")
        card.scroll_into_view_if_needed()
        edge, grid = card.locator(".card-edge").bounding_box(), page.locator(".g").bounding_box()
        y = edge["y"] + 30
        page.mouse.move(edge["x"] + 7, y)
        page.mouse.down()
        page.mouse.move(grid["x"] + grid["width"] * 0.66, y, steps=6)
        page.mouse.up()
        check(card.get_attribute("data-size") == "wide", "pulling a card's edge to two thirds on a tablet makes it two thirds")
        # Nobody watching: Now playing only says so (what's new has its own row, Recently added)
        def quiet(route):
            res = route.fetch()
            d = res.json()
            d["playing"].update(sessions=[], totalKbps=0)
            route.fulfill(response=res, json=d)

        ctx.route("**/api/live", quiet)
        page.reload()
        page.locator("#playing").get_by_text("Nothing's playing").wait_for()
        page.wait_for_timeout(1000)
        check(page.locator("#playing .pcard, #playing img").count() == 0, "no posters in Now playing when nobody's watching")
        check(page.locator(".card").filter(has=page.get_by_role("heading", name="Recently added")).locator(".shelf-x a").count() > 0, "Recently added still has its row")
        ctx.unroute("**/api/live")
        # Phones: one column
        page.set_viewport_size({"width": 390, "height": 844})
        page.reload()
        page.wait_for_selector(".g > .card")
        page.wait_for_timeout(1500)
        check(all(" | " not in r for r in page.evaluate(ROWS)), "phones stack the cards in one column")
finally:
    srv.kill()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
