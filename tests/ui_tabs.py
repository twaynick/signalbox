"""Browser check for the dashboard's tabs, the welcome question and the lettering: the tabs people start with, making and changing them,
a layout from before there were tabs, and what a member sees.

Run:  python3 tests/ui_tabs.py
"""
import json
import os
import re
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
failures = []
KEEP = "radarr,sonarr,sabnzbd,jellyfin,plex,audiobookshelf,seerr,immich,uptimekuma,proxmox,homeassistant,gluetun,tailscale,caddy"
POST = """async ([path, body]) => { const r = await fetch('/api' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; }"""


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_TABS="1", SB_WELCOME="1", SB_KEEP=KEEP))
try:
    base = json.loads(srv.stdout.readline())["base"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        errors = []

        def open_as(user, pw_, w=1280, h=900, touch=False):
            ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch)
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            p = ctx.new_page()
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.goto(base)
            p.fill("#user", user)
            p.fill("#pw", pw_)
            p.get_by_role("button", name="Sign in").click()
            return p

        page = open_as("tanner", "correct-horse-battery")
        tabs = lambda: page.eval_on_selector_all(".rooms [data-tab]", "a => a.map((b) => b.firstChild.textContent)")
        cards = lambda: page.eval_on_selector_all(".g > .card", "a => a.map((c) => c.dataset.card)")
        tab = lambda name: page.locator(".rooms [data-tab]").filter(has_text=re.compile("^" + name)).first
        saved = lambda: page.evaluate("fetch('/api/me').then((r) => r.json())")["dashboard"]
        edit = lambda: page.get_by_role("button", name="Edit layout").first.click()
        done = lambda: page.locator(".layout-bar").get_by_role("button", name="Done").click()

        # ---------- The question on a first sign-in ----------
        expect(page.get_by_role("heading", name="Hi, Tanner")).to_be_visible()
        caps = lambda sel: page.locator(sel).first.evaluate("(e) => { const s = getComputedStyle(e); return [s.textTransform, s.letterSpacing !== 'normal' && parseFloat(s.letterSpacing) > 0, s.fontFamily.split(',')[0].replace(/\"/g, '')]; }")
        check(caps(".btn.primary") == ["uppercase", True, "Share Tech Mono"], "the spaced-out capitals are how it comes")
        page.locator("[data-pick=plain]").click()
        check(caps(".btn.primary") == ["none", False, "Exo 2"], "a pick shows right away")
        page.locator("[data-pick=system]").click()
        check(caps(".btn.primary")[2] == "system-ui" and caps("h1")[2] == "system-ui", "the device's own font is used for everything")
        check(caps(".word")[2] == "Share Tech Mono", "the SignalBox name keeps its look")
        page.locator("[data-pick=plain]").click()
        page.locator("[data-pick=violet]").click()
        page.wait_for_timeout(400)
        page.reload()
        expect(page.get_by_role("heading", name="Hi, Tanner")).to_be_visible()
        expect(page.locator("[data-pick=plain]")).to_have_attribute("aria-pressed", "true")
        expect(page.locator("[data-pick=violet]")).to_have_attribute("aria-pressed", "true")
        page.get_by_role("button", name="Continue").click()
        page.wait_for_selector(".g > .card")
        page.reload()
        page.wait_for_selector(".g > .card")
        check(page.locator(".welcome").count() == 0, "it's asked once")
        check(caps(".btn")[0] == "none", "and the pick stays")
        page.goto(base + "/#/account")
        page.locator("#letters-card [data-pick=classic]").click()
        check(caps(".btn")[0] == "uppercase", "Account changes it back")
        page.wait_for_timeout(300)
        page.goto(base + "/#/")
        page.wait_for_selector(".g > .card")

        # ---------- The tabs people start with ----------
        check(tabs() == ["Overview", "Media", "Home", "Server", "Stats"], f"five tabs to start with {tabs()}")
        check(cards() == ["continue-watching", "playing", "waiting-for-your-ok", "home", "downloads", "links"], f"Overview has the everyday cards {cards()}")
        expect(page.locator("#guide")).to_be_visible()
        expect(page.locator("#guide .guide-step[data-step=layout]")).not_to_have_class(re.compile("done"))
        expect(page.locator("#home .ha-toggle").first).to_be_visible()
        check(page.locator("#home .ha-cam:visible").count() == 0, "the Home card there leaves out the cameras")
        seen = {}
        asked = []
        page.on("request", lambda r: asked.append(r.url))
        for name in tabs():
            asked.clear()
            tab(name).click()
            page.wait_for_timeout(700)
            seen[name] = cards()
            check(tab(name).get_attribute("aria-pressed") == "true" and page.locator(".rooms [aria-pressed=true]").count() == 1, f"{name} opens")
            if name == "Media":
                check(not any("proxmox" in u or "uptime" in u for u in asked), "a tab doesn't ask for the other tabs' cards")
        check("servers" in seen["Server"] and "uptime" in seen["Server"] and "recently-added" in seen["Media"] and seen["Home"] == ["home"], f"every card is where you'd look for it {seen}")
        check(page.locator("#guide").count() == 0, "the guide is only on the first tab")
        tab("Home").click()
        expect(page.locator("#home .ha-cam").first).to_be_visible()
        check(page.evaluate("location.hash") == "#/?tab=home", "a tab has its own address")
        page.reload()
        page.wait_for_selector(".g > .card")
        check(cards() == ["home"], "and stays open after a reload")
        page.mouse.wheel(0, 900)
        page.wait_for_timeout(400)
        box, top = page.locator(".rooms").bounding_box(), page.locator(".top").bounding_box()
        check(page.evaluate("scrollY") > 0 and top["y"] + top["height"] <= box["y"] < 120, "the tabs stay in reach while you scroll")

        # ---------- What needs you ----------
        expect(page.locator(".need", has_text="NAS is down")).to_be_visible()
        expect(tab("Server").locator(".cnt")).to_have_text("1")
        page.locator(".need", has_text="NAS is down").click()
        expect(page.locator("#uptime")).to_be_in_viewport()
        check(tab("Server").get_attribute("aria-pressed") == "true", "NAS is down goes to the Uptime card on Server")
        expect(page.locator(".need", has_text="waiting")).to_have_attribute("href", "#/requests")
        check(saved()["tabs"] is None, "looking around saves nothing")

        # ---------- Changing them ----------
        page.goto(base + "/#/")
        edit()
        expect(page.locator(".tab-tools")).to_be_visible()
        page.get_by_role("button", name="Take Links off this tab").click()
        check("links" not in cards(), "Take off takes a card off")
        page.wait_for_timeout(300)
        check("links" in saved()["hidden"], "and it isn't put back as if it were new")
        page.get_by_role("button", name="Take Continue watching off this tab").click()
        page.wait_for_timeout(300)
        check("continue-watching" not in saved()["hidden"], "a card that's still on another tab isn't put away")
        page.locator(".room-new").click()
        check(page.locator(".tab-name").evaluate("(e) => e === document.activeElement"), "a new tab asks for its name")
        page.keyboard.type("Movie night")
        page.keyboard.press("Enter")
        expect(tab("Movie night")).to_be_visible()
        page.locator(".tab-empty").get_by_role("button", name="Add cards").click()
        dlg = page.locator("dialog.hd-sheet")
        for c in ("Now playing", "Trending", "Links"):
            dlg.get_by_label(f"{c} on Movie night").check()
        expect(dlg.locator(".hd-row", has_text="Now playing")).to_contain_text("Also on Overview")
        dlg.get_by_role("button", name="Done").click()
        page.wait_for_selector(".g > .card")
        check(cards() == ["playing", "trending", "links"], f"the new tab has the cards that were picked {cards()}")
        page.get_by_role("button", name="Make Now playing half").click()
        page.get_by_role("button", name="Move Links up").click()
        page.get_by_role("button", name="Move this tab left").click()
        check(tabs()[-2:] == ["Movie night", "Stats"], f"it moves left {tabs()}")
        # Dropped on another tab
        page.locator('.g > .card[data-card="trending"]').drag_to(tab("Overview"))
        page.wait_for_timeout(300)
        check(cards() == ["playing", "links"], "a card dropped on another tab leaves this one")
        done()
        check(tabs() == ["Overview", "Media", "Home", "Server", "Movie night", "Stats"], f"everybody's in place {tabs()}")
        page.reload()
        page.wait_for_selector(".g > .card")
        check(cards() == ["playing", "links"] and tab("Movie night").get_attribute("aria-pressed") == "true", "all of it is kept")
        d = saved()
        look = {t["name"]: t["look"] for t in d["tabs"]}
        check(look["Movie night"].get("playing") == {"size": "half"} and "playing" not in look["Overview"], "a size counts for its own tab")
        check(d["hidden"] == [], f"links is back, so nothing is put away {d['hidden']}")
        tab("Overview").click()
        check("trending" in cards(), "Overview has the card that was dropped on it")
        edit()
        tab("Movie night").click()
        page.get_by_role("button", name="Delete tab").click()
        page.get_by_role("button", name="Delete Movie night?").click()
        page.wait_for_timeout(400)
        check("Movie night" not in tabs() and saved()["hidden"] == ["links"], "deleting a tab puts away the cards that were only there")
        # A tab with nothing on it is out of the way until you edit again
        page.locator(".room-new").click()
        done()
        check("New tab" not in tabs(), "an empty tab doesn't show")
        # Home's own Customize, on one tab
        tab("Home").click()
        page.locator("#home").get_by_role("button", name="Customize").click()
        page.locator("dialog.hd-sheet").get_by_label("Cameras", exact=False).first.wait_for()
        page.keyboard.press("Escape")
        edit()
        page.get_by_role("button", name="Reset to default").click()
        page.wait_for_timeout(400)
        check(saved()["tabs"] is None, "Reset brings the first tabs back")
        page.goto(base + "/#/")

        # ---------- A layout from before there were tabs ----------
        page.evaluate(POST, ["/me/dashboard", {"order": ["links", "downloads", "playing", "uptime", "servers"], "hidden": ["photos", "caddy"], "cards": {"servers": {"size": "half"}, "home": {"off": ["lights"]}}}])
        page.reload()
        page.wait_for_selector(".g > .card")
        c = cards()
        check(c.index("links") < c.index("downloads") < c.index("playing"), f"their order carries over {c}")
        tab("Server").click()
        c = cards()
        check(c.index("uptime") < c.index("servers") and "caddy" not in c, f"on every tab, and a hidden card stays hidden {c}")
        check("s6" in page.locator("#servers").get_attribute("class"), "so do the sizes")
        tab("Media").click()
        check("photos" not in cards(), "hidden photos stay hidden")
        # A service that's new later goes to its own tab
        page.evaluate(POST, ["/me/dashboard", {"reset": True}])
        page.evaluate(POST, ["/me/dashboard", {"tabs": [{"id": "overview", "name": "Mine", "cards": ["links"]}, {"id": "server", "name": "Rack", "cards": ["servers"]}]}])
        page.goto(base + "/#/library")
        page.reload()
        page.goto(base + "/#/?card=vpn")
        page.wait_for_selector(".g > .card")
        check(tab("Rack").get_attribute("aria-pressed") == "true" and "vpn" in cards(), "a card nobody placed is on the tab it belongs to")
        page.evaluate(POST, ["/me/dashboard", {"reset": True, "guide": "hidden"}])
        ctx_state = page.context.storage_state()
        page.context.close()

        # ---------- Sizes ----------
        for name, w, hgt in (("phone", 390, 844), ("small phone", 340, 700), ("tablet", 820, 1180), ("iPad on its side", 1180, 820)):
            ctx = browser.new_context(viewport={"width": w, "height": hgt}, has_touch=True, is_mobile=w < 600, storage_state=ctx_state)
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            for letters in ("plain", "classic"):
                page.goto(base)
                page.evaluate(POST, ["/me/letters", {"letters": letters}])
                page.reload()
                page.wait_for_selector(".g > .card")
                page.wait_for_timeout(900)
                for t in ("Overview", "Server"):
                    tab(t).tap()
                    page.wait_for_timeout(600)
                    check(page.evaluate("document.scrollingElement.scrollWidth <= innerWidth + 1"), f"{name}, {letters}: {t} has no sideways scroll")
                row = page.locator(".rooms").evaluate("(e) => [e.scrollWidth, e.clientWidth]")
                if w >= 390:
                    check(row[0] <= row[1] + 1, f"{name}, {letters}: all the tabs fit {row}")
                check(page.locator(".rooms button").first.bounding_box()["height"] >= 44, f"{name}, {letters}: the tabs are easy to hit")
            ctx.close()

        # ---------- A member ----------
        page = open_as("mom", "mom-password-1")
        expect(page.get_by_role("heading", name="Hi, Mom")).to_be_visible()
        page.get_by_role("button", name="Continue").click()
        page.wait_for_selector(".g > .card")
        page.wait_for_timeout(600)
        check(page.locator(".rooms").count() == 0 and page.locator(".needs").count() == 0, "a member's few cards are on one page, without tabs")
        n = len(cards())
        edit()
        page.locator(".room-new").click()
        page.keyboard.type("Later")
        page.keyboard.press("Enter")
        page.locator(".tab-tools").get_by_role("button", name="Add cards").click()
        page.locator("dialog.hd-sheet input").first.check()
        page.locator("dialog.hd-sheet").get_by_role("button", name="Done").click()
        done()
        check(len(tabs()) == 2 and n > 1, f"but they can make tabs too {tabs()}")
        check(not errors, f"no errors on the page {errors}")
        browser.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failures")
raise SystemExit(1 if failures else 0)
