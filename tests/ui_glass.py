"""Browser check for the glass look on phones, tablets and computers: nothing sticks out of its bubble, floating things don't cover each other,
only floating things blur, and nothing makes the page wider than the screen.

Run:  python3 tests/ui_glass.py [out-dir]
"""
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []

PAGES = ["/", "/library", "/movie/2", "/show/10", "/episode/301", "/list", "/requests", "/downloads", "/books", "/music", "/photos", "/immich",
         "/offline", "/search", "/account", "/year", "/settings/services", "/settings/people", "/settings/requests", "/settings/playback", "/settings/photos", "/settings/tvs", "/settings/cache",
         "/library?tab=collections", "/collection/7001", "/library?tab=playlists"]
WIDE = [(1440, 900), (820, 1100)]  # a laptop, and a tablet held upright
FLOATING = {"tabbar", "more-sheet", "brand", "find", "bell", "menu", "alert-panel", "player", "imbar", "imup", "toast"}

# Text closer than 5 px to the left or right edge of anything drawn as a rounded box
TIGHT = r"""() => {
  const out = new Set();
  for (const e of document.querySelectorAll('main *, .tabbar *, .top *')) {
    const c = getComputedStyle(e), r = e.getBoundingClientRect();
    if (!r.width || e.closest('svg, select, .avatar') || e.matches('input, textarea') || c.overflowX !== 'visible') continue;
    const see = (x) => !/, 0\)$|transparent/.test(x);
    const drawn = parseFloat(c.borderTopWidth) > 0 && see(c.borderTopColor) || c.boxShadow !== 'none' || c.backgroundImage !== 'none' || see(c.backgroundColor);
    if (parseFloat(c.borderTopLeftRadius) < 6 || !drawn) continue;
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    let n, left = Infinity, right = -Infinity;
    while ((n = walk.nextNode())) {
      if (!n.data.trim()) continue;
      let p = n.parentElement, skip = false;
      for (; p && p !== e; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible' || getComputedStyle(p).position === 'absolute') skip = true;
      if (skip) continue;
      const g = document.createRange(); g.selectNodeContents(n);
      for (const q of g.getClientRects()) { left = Math.min(left, q.left); right = Math.max(right, q.right); }
    }
    if (left < Infinity && Math.min(left - r.left, r.right - right) < 5) out.add(`${e.className}: ${e.textContent.trim().slice(0, 30)}`);
  }
  return [...out];
}"""
# Dropdowns that Safari would draw itself (it ignores min-height), or that aren't as tall as the button or box beside them
UNEVEN = r"""() => {
  const out = [];
  for (const s of document.querySelectorAll('select')) {
    const r = s.getBoundingClientRect(), name = s.getAttribute('aria-label') || s.className;
    if (!r.width) continue;
    if (getComputedStyle(s).appearance !== 'none') out.push(`${name}: drawn by the browser`);
    for (const e of s.parentElement.children) {
      const q = e.getBoundingClientRect();
      if (e !== s && e.matches('.btn, .input') && q.width && q.top < r.bottom && q.bottom > r.top && Math.abs(q.height - r.height) > .5) out.push(`${name}: ${r.height} next to ${q.height}`);
    }
  }
  return out;
}"""
BLURRED = "() => [...document.querySelectorAll('body *')].filter((e) => { const f = getComputedStyle(e).backdropFilter; return f && f !== 'none' && e.getBoundingClientRect().width; }).map((e) => e.id || e.classList[0])"


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def phone(pw, base):
    ctx = pw.chromium.launch().new_context(viewport={"width": 390, "height": 797}, device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    ctx.new_cdp_session(page).send("Emulation.setSafeAreaInsetsOverride", {"insets": {"bottom": 34}})
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    page.wait_for_selector(".tabbar")
    return page


def computer(pw, base, size):
    ctx = pw.chromium.launch().new_context(viewport={"width": size[0], "height": size[1]})
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    page.wait_for_selector(".top .me")
    return page


def pages(args):
    base, some, size = args
    with sync_playwright() as pw:
        page = computer(pw, base, size) if size else phone(pw, base)
        for path in some:
            name = f"{size[0]} wide, {path}" if size else path
            page.goto("about:blank")
            page.goto(f"{base}/#{path}")
            page.wait_for_timeout(5000 if path == "/" else 2300)
            tight = page.evaluate(TIGHT)
            check(not tight, f"{name}: text stays inside its bubbles {tight or ''}")
            uneven = page.evaluate(UNEVEN)
            check(not uneven, f"{name}: dropdowns are as tall as what's beside them {uneven or ''}")
            extra = [x for x in page.evaluate(BLURRED) if x not in FLOATING]
            check(not extra, f"{name}: only floating things blur {extra or ''}")
            check(page.evaluate("document.scrollingElement.scrollWidth <= innerWidth + 1"), f"{name}: no sideways scroll")


            same = page.evaluate("(() => { const w = (s) => Math.round(document.querySelector(s).getBoundingClientRect().width); return [w('.top .me .avatar'), w('.top .bell')]; })()")
            check(same[0] == same[1], f"{name}: the profile picture is as big as the bell {same}")
            if size:
                top = page.locator(".top").bounding_box()
                check(top["height"] < 125, f"{name}: the bar at the top is one or two lines ({round(top['height'])} px)")
                check(page.evaluate("(() => { const n = document.querySelector('.top .nav'), o = n.querySelector('.on'); if (!o) return true; const a = n.getBoundingClientRect(), b = o.getBoundingClientRect(); return b.left >= a.left - 1 && b.right <= a.right + 1; })()"), f"{name}: the open page shows in the menu")


def wide_floating(base):
    with sync_playwright() as pw:
        page = computer(pw, base, WIDE[0])
        page.wait_for_timeout(1500)
        page.evaluate("scrollTo(0, 500)")
        page.locator(".top .bell").click()
        page.wait_for_timeout(400)
        bar, box = page.locator(".top").bounding_box(), page.locator(".alert-panel").bounding_box()
        check(bar["y"] >= 10 and bar["x"] >= 20, "the top bar floats clear of the edges while the page scrolls")
        check(box["y"] >= bar["y"] + bar["height"] and box["x"] + box["width"] <= 1440 - 20, "alerts open under the bar")
        check(page.evaluate("getComputedStyle(document.querySelector('.top')).backdropFilter") == "none", "the bar's blur isn't on the bar itself (alerts inside it couldn't blur the page)")
        page.screenshot(path=str(OUT / "glass-wide-alerts.png"))
        # A tablet on its side: the name shows whenever the whole menu fits beside it
        fits = "() => { const n = document.querySelector('.top .nav'); return n.scrollWidth <= n.clientWidth + 1; }"
        for links, wide, shown in ((10, 1080, False), (10, 1250, True), (8, 1180, True)):
            page.set_viewport_size({"width": wide, "height": 820})
            page.evaluate("(n) => document.querySelectorAll('.top .nav .nl').forEach((e) => { e.style.display = n < 10 && /Music|Books/.test(e.textContent) ? 'none' : ''; })", links)
            page.wait_for_timeout(300)
            check(page.locator(".top .word").is_visible() == shown, f"{wide} wide, {links} in the menu: the name is {'shown' if shown else 'out of the way'}")
            check(not shown or page.evaluate(fits), f"{wide} wide, {links} in the menu: the whole menu fits beside it")
        page.set_viewport_size({"width": WIDE[0][0], "height": WIDE[0][1]})
        page.goto(f"{base}/#/movie/2")
        page.locator(".btn.ib.more").first.click()
        page.locator(".menu [role=menuitem]", has_text="Find releases").click()
        page.wait_for_timeout(1500)
        page.screenshot(path=str(OUT / "glass-wide-dialog.png"))
        check("blur" in page.evaluate("getComputedStyle(document.querySelector('dialog.sheet')).backdropFilter"), "boxes over the page are glass")


def floating(base):
    with sync_playwright() as pw:
        page = phone(pw, base)
        box = lambda sel: page.locator(sel).first.bounding_box()
        above = lambda a, b: a["y"] + a["height"] <= b["y"]
        page.wait_for_timeout(1500)
        bar = box(".tabbar")
        check(bar["x"] >= 10 and bar["y"] + bar["height"] < 797 - 10, "the bottom bar floats clear of the edges")
        page.locator(".tabbar button").click()
        page.wait_for_timeout(200)
        check(above(box(".more-sheet"), bar), "More opens above the bar")
        page.screenshot(path=str(OUT / "glass-more.png"))
        page.locator(".tabbar button").click()
        page.locator(".top .bell").click()
        page.wait_for_timeout(400)
        p = box(".alert-panel")
        check(p["x"] >= 0 and p["x"] + p["width"] <= 390, "alerts fit on the screen")
        page.screenshot(path=str(OUT / "glass-alerts.png"))
        # Press, hold and slide along the bar; a quick tap still works; sliding off the bar changes nothing
        cdp = page.context.new_cdp_session(page)
        y = bar["y"] + bar["height"] / 2
        mid = lambda i: (lambda b: b["x"] + b["width"] / 2)(page.locator(".tabbar > .tab").nth(i).bounding_box())
        where = lambda: page.evaluate("location.hash")

        def touch(kind, x=0, dy=0, wait=40):
            cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": x, "y": y - dy}]})
            page.wait_for_timeout(wait)

        page.goto(f"{base}/#/")
        page.wait_for_timeout(1000)
        x0, x1, x2 = mid(0), mid(1), mid(2)
        touch("touchStart", x0, wait=350)
        check(page.locator(".lens").count() == 1, "holding a button lifts the lens")
        touch("touchMove", (x0 + x1) / 2 + 12, wait=350)
        page.screenshot(path=str(OUT / "glass-lens.png"))
        touch("touchMove", x1 + 4, wait=250)
        check(where() in ("", "#/"), "nothing opens while the finger is down")
        touch("touchEnd", wait=900)
        check(where() == "#/library", f"letting go opens the button under the lens ({where()})")
        check(page.locator(".lens").count() == 0 and page.locator(".tabbar > .tab").nth(1).get_attribute("aria-current") == "page", "and the lens is gone")
        touch("touchStart", x1, wait=300)
        touch("touchMove", x2, 200, wait=200)
        touch("touchEnd", wait=500)
        check(where() == "#/library" and page.locator(".lens").count() == 0, "sliding off the bar changes nothing")
        touch("touchStart", x0)
        touch("touchEnd", wait=600)
        check(where() == "#/", "a quick tap opens a page as before")
        page.goto(f"{base}/#/movie/2")
        page.wait_for_selector(".btn.ib.more")
        page.wait_for_timeout(1500)
        page.locator(".btn.ib.more").first.click()
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "glass-menu.png"))
        page.goto(f"{base}/#/immich")
        page.get_by_role("button", name="Select", exact=True).click()
        page.locator("main .ph, main [data-id]").first.click()
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "glass-select.png"))
        if page.locator(".imbar:visible").count():
            check(above(box(".imbar"), bar), "Immich's selection bar sits above the bottom bar")


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_ART="1"))
try:
    base = json.loads(proc.stdout.readline())["base"]
    with sync_playwright() as pw:  # something to see on the playlist pages
        made = phone(pw, base).evaluate("""() => fetch('/api/playlists', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: '{"name":"Rainy day","kind":"collection","id":7001}' }).then((r) => { if (!r.ok) throw new Error('no playlist'); return r.json() })""")
    PAGES.append(f"/playlist/{made['id']}")
    with ThreadPoolExecutor(6) as pool:
        jobs = [pool.submit(pages, (base, PAGES[i::3], size)) for size in [None, *WIDE] for i in range(3)]
        jobs += [pool.submit(floating, base), pool.submit(wide_floating, base)]
        for j in jobs:
            j.result()
finally:
    proc.terminate()
print(f"{len(failures)} failures")
sys.exit(1 if failures else 0)
