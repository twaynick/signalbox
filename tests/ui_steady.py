"""Browser check that the dashboard stays where it is near the bottom while the cards further up refresh.

Safari on iPhone can measure the page in the middle of a refresh. This test does the same on purpose, after every change to
the page, so a card that's empty for a moment moves the page up here too.

Run:  python3 tests/ui_steady.py [chromium|webkit]
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ENGINE = sys.argv[1] if len(sys.argv) > 1 else "chromium"
failures = []
SETUP = """
  try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}
  // Refreshes that are 10 seconds or more apart come 6 times as fast, so the test doesn't take minutes
  const real = window.setInterval;
  window.setInterval = (fn, ms, ...a) => real(fn, ms >= 10000 ? ms / 6 : ms, ...a);
  window.moved = {}; window.drawn = {}; window.watching = false;
  let last = null;
  for (const name of ['replaceChildren', 'append']) {
    const own = Element.prototype[name];
    Element.prototype[name] = function (...a) {
      const out = own.apply(this, a);
      if (!window.watching) return out;
      const s = document.scrollingElement, card = this.closest('[data-card]');
      void s.scrollHeight; // the browser lays the page out here, and moves it when it's too short
      const y = s.scrollTop, id = card ? card.dataset.card : this.className || this.tagName;
      if (card && name === 'replaceChildren') window.drawn[id] = (window.drawn[id] || 0) + 1;
      if (last !== null && y < last - 2) window.moved[id] = Math.max(window.moved[id] || 0, Math.round(last - y));
      last = y;
      return out;
    };
  }
"""


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        ctx = getattr(pw, ENGINE).launch().new_context(viewport={"width": 428, "height": 926}, has_touch=True, is_mobile=True)
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
        ctx.add_init_script(SETUP)
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        page.wait_for_selector("#home .ha-tv")
        page.wait_for_timeout(3000)
        page.evaluate("""() => {
          document.querySelector('#home .ha-tv').dataset.same = '1';
          const down = () => window.scrollTo(0, document.scrollingElement.scrollHeight);
          down(); window.watching = true;
          setInterval(down, 700); // back to the bottom, so every card gets its turn there
        }""")
        page.wait_for_timeout(13000)
        moved, drawn = page.evaluate("[window.moved, window.drawn]")
        check(len(drawn) >= 12, f"plenty of cards refreshed meanwhile ({len(drawn)})")
        check(not moved, f"none of them moved the page {moved or ''}")
        check(page.locator('#home .ha-tv[data-same="1"]').count() == 1, "the Home card isn't drawn again when nothing changed")
        check(page.evaluate("[...document.querySelectorAll('#grid *, .g *')].every((e) => !e.style.minHeight.endsWith('px') || e.matches('input, select, button'))"), "no card is left with a fixed height")
        check(not errs, f"no script errors {errs or ''}")
finally:
    srv.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
