"""Browser check for long dashboard cards on a phone: they start short, a button opens the rest, and wider screens don't change.

Run:  python3 tests/ui_fold.py [out-dir]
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


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


# A homelab with enough in it to make these cards long
MONITORS = [{"name": n, "status": "up", "ms": 3, "uptime24h": 100, "source": "uptimekuma"} for n in ["Home Assistant", "Plex", "Proxmox", "Pulsarr", "Radarr", "SABnzbd", "Sonarr", "Tautulli", "Budget", "Media Server"]]
MACHINES = [{"name": f"machine-{i}", "os": "linux", "online": i < 7, "ip": f"100.64.0.{i + 1}", "host": f"machine-{i}", "seen": "2026-09-01T00:00:00Z", "update": i > 6} for i in range(15)]
SITES = [{"title": f"site{i}.example.com", "sub": f"192.168.1.20:80{i:02d}"} for i in range(14)]
UPTIME = {"monitors": MONITORS, "errors": [], "up": 10, "down": 0, "total": 10, "certsSoon": []}
TAILNET = {"online": 7, "devices": MACHINES, "expiring": 2, "updates": 8, "waiting": 0}
CADDY = {"sum": "14 sites", "stats": [{"label": "Sites", "value": "14"}, {"label": "Upstreams failing", "value": "0", "tone": "ok"}], "sections": [{"title": "Sites", "rows": SITES}]}

def answer(data):
    return lambda route: route.fulfill(json=data)


CARD = """(k) => {
  const c = document.querySelector(`[data-card="${k}"]`), box = c.querySelector('.card-scroll'), b = c.querySelector('.card-fold');
  const r = box.getBoundingClientRect(), rows = [...box.querySelectorAll('.mon, .li, .svc-tile')].map((e) => e.getBoundingClientRect());
  return { tall: Math.round(c.getBoundingClientRect().height), top: Math.round(c.getBoundingClientRect().top), text: b.offsetParent ? b.textContent : null, open: b.getAttribute('aria-expanded'),
    shown: rows.filter((e) => e.bottom <= r.bottom + 1).length, half: rows.filter((e) => e.top < r.bottom - 1 && e.bottom > r.bottom + 1).length, rows: rows.length };
}"""

srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        ctx = pw.chromium.launch().new_context(viewport={"width": 428, "height": 926}, has_touch=True, is_mobile=True, device_scale_factor=2)
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
        for path, data in (("uptime", UPTIME), ("tailnet", TAILNET), ("lab/caddy", CADDY)):
            ctx.route(f"**/api/{path}", answer(data))

        def health(route):
            res = route.fetch()
            d = res.json()
            d["services"] = d["services"][:20]
            d["services"][-1].update(up=False, error="Not answering")
            route.fulfill(response=res, json=d)

        ctx.route("**/api/health", health)
        ctx.add_init_script("""try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}
          window.errs = []; window.addEventListener('error', (e) => window.errs.push(e.message));""")
        page = ctx.new_page()
        page.set_default_timeout(10000)

        def ready():
            page.wait_for_selector("[data-card=services] .svc-tile", state="attached")
            page.wait_for_selector("[data-card=caddy] .li", state="attached")
            page.wait_for_selector("[data-card=home] .ha-tv", state="attached")
            page.wait_for_timeout(1200)

        def shot(name):
            page.locator(f"[data-card={name}]").scroll_into_view_if_needed()
            page.locator(f"[data-card={name}]").screenshot(path=str(OUT / f"fold-{name}.png"))

        card = lambda k: page.evaluate(CARD, k)
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        ready()
        for k in ("uptime", "tailnet", "caddy", "services"):
            c = card(k)
            check(c["tall"] < 480, f"{k} starts short ({c['tall']} px)")
            check(c["half"] == 0 and c["text"] == f"Show {c['rows'] - c['shown']} more", f"{k} ends after a whole row and counts the rest ({c['shown']} of {c['rows']}, \"{c['text']}\")")
            shot(k)
        check(page.evaluate("document.querySelector('.svc-tile:has(.dot.down)').getBoundingClientRect().bottom <= document.querySelector('[data-card=services] .card-scroll').getBoundingClientRect().bottom"), "a service that's down is in the part that shows")
        for k in ("home", "playing", "downloads", "waiting-for-your-ok"):
            check(card(k)["text"] is None, f"{k} is never cut")
        short = card("tailnet")["tall"]
        fold = page.locator("[data-card=tailnet] .card-fold")
        fold.click()
        page.wait_for_timeout(500)
        c = card("tailnet")
        check(c["shown"] == c["rows"] and c["text"] == "Show less" and c["open"] == "true", "the button opens the whole card")
        page.reload()
        ready()
        check(card("tailnet")["text"] == "Show less" and card("uptime")["text"] != "Show less", "an open card is still open after a reload, and only that one")
        fold.scroll_into_view_if_needed()
        fold.click()
        page.wait_for_timeout(500)
        c = card("tailnet")
        check(c["tall"] == short and 0 <= c["top"] < 926 - 200, f"closing it goes back to the card's title ({c['top']} px from the top)")
        # Something further down gets the keyboard: the card opens
        page.evaluate("document.querySelectorAll('[data-card=services] .svc-open')[15].focus()")
        page.wait_for_timeout(200)
        check(card("services")["text"] == "Show less", "a card opens when the keyboard gets to something that's cut off")
        check(page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "nothing sticks out sideways")
        # Turned sideways or on a bigger screen: as before
        page.set_viewport_size({"width": 926, "height": 428})
        page.wait_for_timeout(500)
        check(page.evaluate("[...document.querySelectorAll('.card-fold')].every((b) => !b.offsetParent) && !document.querySelector('.card.folded')"), "no buttons and nothing cut on a wide screen")
        page.set_viewport_size({"width": 428, "height": 926})
        page.wait_for_timeout(500)
        check(card("uptime")["text"] is not None, "short again when it's turned back")
        check(not page.evaluate("window.errs"), f"no script errors {page.evaluate('window.errs')}")
finally:
    srv.kill()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
