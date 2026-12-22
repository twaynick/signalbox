"""Browser check for the Links card: adding, icons in circles, moving, groups, phones and narrow cards.

Run:  python3 tests/ui_links.py [out-dir]
"""
import http.server
import json
import struct
import subprocess
import sys
import threading
import zlib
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


def png(paint, n=48):
    """A small picture: paint(x, y) gives (r, g, b, a)"""
    rows = b"".join(b"\0" + bytes(v for x in range(n) for v in paint(x, y)) for y in range(n))
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 6, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows)) + part(b"IEND", b"")


middle = lambda x, y: 14 <= x < 34 and 14 <= y < 34
ICONS = {
    "tile": png(lambda x, y: (255, 255, 255, 255) if middle(x, y) else (220, 40, 40, 255)),  # a full background
    "black": png(lambda x, y: (10, 10, 10, 255) if middle(x, y) else (0, 0, 0, 0)),
    "corners": png(lambda x, y: (40, 90, 230, 255) if x < 24 else (240, 200, 40, 255)),  # a circle would cut something off
    "empty": png(lambda x, y: (0, 0, 0, 0)),
    "scheme": b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><style>path{fill:#111}@media (prefers-color-scheme: dark){path{fill:#fff}}</style><path d="M14 14h20v20H14z"/></svg>',
}


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.path.strip("/")
        body = ICONS.get(name[:-4]) if name.endswith(".ico") else f'<link rel="icon" href="/{name}.ico">'.encode() if name in ICONS else None
        self.send_response(200 if body else 404)
        self.end_headers()
        self.wfile.write(body or b"no")

    def log_message(self, *a):
        pass


site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
threading.Thread(target=site.serve_forever, daemon=True).start()
at = f"127.0.0.1:{site.server_port}"
OVER = """() => { const c = document.querySelector('#links'), edge = c.getBoundingClientRect().right - parseFloat(getComputedStyle(c).paddingRight);
  return [...c.querySelectorAll('*')].filter((e) => !e.matches('.card-scroll') && e.getBoundingClientRect().width && e.getBoundingClientRect().right > edge + 1).map((e) => e.className || e.tagName).slice(0, 5); }"""
names = lambda page: page.locator("#links .lk-t b").all_inner_texts()

srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        ctx = pw.chromium.launch().new_context(viewport={"width": 1440, "height": 900}, color_scheme="dark")
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base)
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        card = page.locator("#links")
        card.get_by_text("Put the sites you open a lot here").wait_for()
        check(card.get_by_role("button", name="Edit").count() == 0, "nothing to edit on an empty card")

        card.get_by_role("button", name="Add link").click()
        sheet = page.locator("dialog.link-sheet")
        page.fill("#lk-url", "not an address")
        sheet.get_by_role("button", name="Add link").click()
        sheet.locator(".msg.err").wait_for()
        check("doesn't look right" in sheet.inner_text(), "a bad address says so, and the sheet stays open")
        for name in ICONS:
            page.fill("#lk-url", f"{at}/{name}")
            page.fill("#lk-name", name.title())
            page.fill("#lk-group", "Pictures")
            sheet.get_by_role("button", name="Add and do another").click()
            sheet.get_by_text(f"Added {name.title()}").wait_for()
        page.fill("#lk-url", "https://radarr.example.com")
        page.fill("#lk-name", "")
        page.fill("#lk-group", "")
        page.fill("#lk-note", "Movies")
        page.keyboard.press("Enter")
        sheet.wait_for(state="detached")
        check(names(page) == ["radarr.example.com", "Tile", "Black", "Corners", "Empty", "Scheme"], "links without a group come first")
        page.wait_for_function("document.querySelectorAll('#links .link-ic').length === 4")
        look = page.evaluate("Object.fromEntries([...document.querySelectorAll('#links .lk')].map((e) => [e.querySelector('b').textContent, e.firstChild.className.replace(/svc-logo|link-ic/g, '').trim()]))")
        check(look["Tile"] == "fill", "an icon with a full background reaches the circle's edge")
        check(look["Black"] == "dark", "a black icon gets a light circle")
        check(look["Corners"] == "", "an icon that a circle would cut into stays whole inside it")
        check(look["Empty"] == "mono-logo", "an icon with nothing in it shows letters")
        check(look["Scheme"] == "dark", "an icon that changes in dark mode still shows up against its circle")
        check(page.locator("#links img[src='/api/logo/radarr.png']").count() == 1, "a link to Radarr has Radarr's logo")
        a = card.locator("a.lk").nth(1)
        check(a.get_attribute("target") == "_blank" and "noopener" in a.get_attribute("rel"), "links open in a new tab")
        card.screenshot(path=str(OUT / "links-wide.png"))

        # Moving
        card.get_by_role("button", name="Edit", exact=True).click()
        fwd = card.get_by_role("button", name="Move Tile forward")
        fwd.click()
        page.keyboard.press("Enter")  # still focused on the same arrow after redrawing
        page.wait_for_timeout(600)
        check(names(page)[1:4] == ["Black", "Corners", "Tile"], "the arrow moves a link, twice from the keyboard")
        check(page.evaluate("document.activeElement.dataset.f[0]") == "f", "and keeps the focus once it's saved")
        card.locator(".lk", has_text="Tile").drag_to(card.locator(".lk", has_text="radarr"), target_position={"x": 5, "y": 20})
        page.wait_for_timeout(600)
        check(names(page)[:2] == ["Tile", "radarr.example.com"], "dragging moves a link, into another group too")
        card.locator(".lk-open", has_text="Corners").click()
        page.fill("#lk-group", "Zed")
        sheet.get_by_role("button", name="Save").click()
        sheet.wait_for(state="detached")
        card.get_by_role("button", name="Move Zed up").click()
        page.wait_for_timeout(600)
        check(card.locator(".lk-head h3").all_text_contents() == ["Zed", "Pictures"], "groups move too")
        card.locator(".lk-open", has_text="Empty").click()
        sheet.get_by_role("button", name="Remove").click()
        sheet.get_by_role("button", name="Press again to remove").click()
        sheet.wait_for(state="detached")
        order = names(page)
        page.reload()
        page.wait_for_selector("#links .lk")
        check(names(page) == order == ["Tile", "radarr.example.com", "Corners", "Black", "Scheme"], "all of it is still there after a reload")
        check(page.locator("#links .lk.edit").count() == 0, "and the card is back to normal")

        # Sizes: a third of a wide screen and of a tablet, and a phone, plain and while editing
        page.evaluate("fetch('/api/me/dashboard', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ cards: { links: { size: 'third' } } }) })")
        for w in (1440, 744, 390, 320):
            page.set_viewport_size({"width": w, "height": 900})
            page.reload()
            page.wait_for_selector("#links .lk")
            page.wait_for_timeout(800)
            check(not page.evaluate(OVER), f"{w} wide: nothing sticks out of the card {page.evaluate(OVER)}")
            card.screenshot(path=str(OUT / f"links-{w}.png"))
            card.get_by_role("button", name="Edit", exact=True).click()
            check(not page.evaluate(OVER), f"{w} wide, editing: nothing sticks out {page.evaluate(OVER)}")
        check(not errors, f"no errors on the page {errors}")
finally:
    srv.kill()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
