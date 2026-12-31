"""Browser check for collections and playlists, on the web app and the TV web app.

Run:  python3 tests/ui_lists.py [out-dir]      (TV_OLD=1: the TV part as an older TV draws it)
"""
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests" / "roku"))
from drive import art_png  # noqa: E402

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=dict(os.environ, SB_MOCK_ART="1"))
base = json.loads(proc.stdout.readline())["base"]
cookie = ""


def call(path, body=None, **headers):
    r = urllib.request.urlopen(urllib.request.Request(base + path, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", "X-SignalBox": "1", **headers}))
    return json.loads(r.read()), (r.headers.get("Set-Cookie") or "").split(";")[0]


errs = []


def watch(page):
    page.on("console", lambda m: errs.append(f"console: {m.text}") if m.type == "error" else None)
    page.on("response", lambda r: errs.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    return page


def web(b):
    def context(w, h, **more):
        ctx = b.new_context(viewport={"width": w, "height": h}, **more)
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        ctx.set_default_timeout(8000)
        ctx.add_cookies([{"name": cookie.split("=")[0], "value": cookie.split("=", 1)[1], "url": base}])
        return watch(ctx.new_page())

    p = context(1440, 900)
    phone = context(390, 797, device_scale_factor=2, is_mobile=True, has_touch=True)

    def shot(name, page=p):
        page.wait_for_timeout(700)
        page.screenshot(path=str(OUT / f"{name}.png"))

    def names():
        return p.locator(".pllist .etitle").all_inner_texts()

    # ---------- Collections ----------
    p.goto(f"{base}/#/library")
    p.get_by_role("button", name="Collections").click()
    card = p.locator(".pgrid .pcard").filter(has_text="Harbor Lights Collection")
    expect(card).to_contain_text("4 movies")
    check(p.locator(".counts").is_hidden() and p.locator("select[aria-label=Sort]").is_hidden(), "sorting and missing files make no sense for collections, so they're away")
    shot("90-collections")
    phone.goto(f"{base}/#/library?tab=collections")
    phone.wait_for_selector(".pgrid .pcard")
    shot("91-phone-collections", phone)
    card.click()
    expect(p.get_by_role("heading", name="Harbor Lights Collection")).to_be_visible()
    check(p.locator(".pgrid .pcard").count() == 5, "every movie in the series, the missing one too")
    expect(p.locator(".pgrid .pcard").last).to_contain_text("Not in library")
    check(p.locator(".pgrid .pcard").last.get_attribute("href").startswith("#/title/movie/"), "the missing one opens a page where it can be added")
    shot("92-collection")
    phone.goto(f"{base}/#/collection/7001")
    phone.wait_for_selector(".pgrid .pcard")
    shot("93-phone-collection", phone)
    p.locator(".pgrid .pcard").nth(1).click()
    row = p.locator(".collrow")
    expect(row).to_contain_text("Harbor Lights Collection")
    check(row.locator("[aria-current]").count() == 1, "a movie's page shows its series, with this one marked")
    row.scroll_into_view_if_needed()
    shot("94-movie-collection-row")

    # ---------- Playlists ----------
    p.goto(f"{base}/#/movie/2")
    p.get_by_role("button", name="Add to playlist").click()
    dlg = p.get_by_role("dialog")
    dlg.get_by_label("Name for a new playlist").fill("Friday night")
    dlg.get_by_role("button", name="Make a new playlist").click()
    expect(p.locator("#toasts")).to_contain_text("Added to Friday night")
    p.goto(f"{base}/#/show/11/season/2")
    p.get_by_role("button", name="Add to playlist").click()
    line = dlg.get_by_role("button", name="Friday night")
    expect(line).to_have_attribute("aria-pressed", "false")
    line.click()
    expect(line).to_have_attribute("aria-pressed", "true")
    expect(p.locator("#toasts")).to_contain_text("Added to Friday night")
    shot("95-add-to-playlist")
    dlg.get_by_role("button", name="Done").click()
    p.goto(f"{base}/#/collection/7001")
    p.get_by_role("button", name="Add to playlist").click()
    dlg.get_by_role("button", name="Friday night").click()
    expect(dlg.get_by_role("button", name="Friday night")).to_have_attribute("aria-pressed", "true")
    phone.goto(f"{base}/#/collection/7001")
    phone.get_by_role("button", name="Add to playlist").click()
    phone.wait_for_selector("dialog .impick")
    shot("96-phone-add-to-playlist", phone)
    dlg.get_by_role("button", name="Done").click()

    p.goto(f"{base}/#/library?tab=playlists")
    expect(p.locator(".pgrid .pcard")).to_contain_text("Friday night")
    shot("97-playlists")
    p.locator(".pgrid .pcard").click()
    expect(p.get_by_role("heading", name="Friday night")).to_be_visible()
    first = names()
    check(first[0] == "Paddington in Peru" and len(first) > 6, f"the movie, the season and the collection are all in it ({len(first)})")
    shot("98-playlist")
    phone.goto(p.url)
    phone.wait_for_selector(".pllist .ewrap")
    shot("99-phone-playlist", phone)
    phone.get_by_role("button", name="Edit", exact=True).click()
    shot("100-phone-playlist-edit", phone)

    p.get_by_role("button", name="Edit", exact=True).click()
    p.get_by_role("button", name=f"Move {first[1]} up").click()
    p.get_by_role("button", name=f"Move {first[2]} up").click()
    want = [first[1], first[2], first[0]]
    check(names()[:3] == want, "the arrows move things, right away")
    p.locator(".pllist .ewrap").nth(3).drag_to(p.locator(".pllist .ewrap").nth(0), target_position={"x": 60, "y": 8})
    want = [first[3]] + want
    check(names()[:4] == want, "and so does dragging")
    p.get_by_role("button", name=f"Remove {first[-1]}").click()
    p.wait_for_timeout(600)
    shot("101-playlist-edit")
    p.reload()
    p.wait_for_selector(".pllist .ewrap")
    check(names() == want + first[4:-1], "all of it is saved")
    p.get_by_role("button", name="Rename").click()
    p.get_by_role("dialog").get_by_label("Name").fill("Movie night")
    p.get_by_role("dialog").get_by_role("button", name="Save").click()
    expect(p.get_by_role("heading", name="Movie night")).to_be_visible()

    p.goto(f"{base}/#/search?q=movie%20night")
    expect(p.get_by_label("Collections and playlists", exact=True)).to_contain_text("Movie night")
    p.go_back()
    p.wait_for_selector(".pllist .ewrap")

    # ---------- Playing in order ----------
    pid = p.url.rsplit("/", 1)[1]
    items = call(f"/api/playlists/{pid}", Cookie=cookie)[0]["items"]
    film = next(x for x in items if x["kind"] == "movie" and x["id"] == 2)
    eps = [x for x in items if x["kind"] == "episode"]
    call(f"/api/playlists/{pid}/order", {"keys": [eps[0]["key"], film["key"], eps[1]["key"]]}, Cookie=cookie)
    p.reload()
    p.get_by_role("link", name="Play", exact=True).click()
    p.wait_for_selector(".watch video")
    check(f"list=p{pid}" in p.url and "Movie night, 1 of" in p.inner_text(".vtop .sub"), f"Play starts at the top and says where it is ({p.inner_text('.vtop .sub')})")
    p.mouse.move(400, 400)
    p.get_by_role("link", name="Next ›").click()
    p.wait_for_url(f"**/watch/movie/2?list=p{pid}")
    check(True, "after an episode comes the movie")
    p.wait_for_selector(".watch video")
    p.wait_for_timeout(1500)
    p.evaluate("(() => { const v = document.querySelector('.watch video'); v.currentTime = Math.max(0, v.duration - 0.4); })()")
    p.wait_for_selector(".upnext", timeout=20000)
    check(eps[1]["title"] in p.inner_text(".upnext"), f"the end of a movie offers what's next in the list ({p.inner_text('.upnext .upt')})")
    shot("102-up-next")
    p.get_by_role("button", name="Play now").click()
    p.wait_for_url(f"**/watch/episode/{eps[1]['id']}?list=p{pid}")
    p.get_by_role("link", name="Back", exact=True).click()
    p.wait_for_url(f"**/playlist/{pid}")
    check(True, "and Back goes to the playlist")
    p.get_by_role("link", name="Shuffle").click()
    p.wait_for_selector(".watch video, .vmsg")
    check("seed=" in p.url and "1 of" in p.inner_text(".vtop .sub"), "Shuffle plays the list in another order")
    p.wait_for_timeout(500)
    # Shuffle can start on a sample movie that has no file here; any other error still counts
    if "seed=" in p.url and any(e.startswith("404 ") and "/api/play/movie/5" in e for e in errs):
        errs[:] = [e for e in errs if not (e.startswith("404 ") and "/api/play/movie/5" in e) and "status of 404" not in e]
    p.goto(f"{base}/#/playlist/{pid}")
    p.get_by_role("button", name="Delete playlist").click()
    p.get_by_role("dialog").get_by_role("button", name="Delete playlist").click()
    expect(p.locator(".pgrid")).to_contain_text("You don't have a playlist yet")


def tv(b):
    def link(name):
        s, _ = call("/api/tv/pair/start", {"deviceName": name})
        call("/api/tvs/link", {"code": s["code"], "shared": False}, Cookie=cookie)
        return call("/api/tv/pair/poll", {"pairId": s["pairId"], "poll": s["poll"]})[0]

    t = link("Bedroom TV")
    auth = {"Authorization": f"Bearer {t['token']}"}
    call("/api/tv/welcome", {}, **auth)
    call("/api/tv/avatar", {"avatar": "fox"}, **auth)
    # The web part watched some of these, and Play starts at the first one that's left
    for key in ("movie:2", "episode:403"):
        kind, id = key.split(":")
        call("/api/tv/progress/mark", {"kind": kind, "id": int(id), "watched": False}, **auth)
    ctx = b.new_context(viewport={"width": 1280, "height": 720})
    ctx.set_default_timeout(8000)
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    ctx.add_init_script(f"localStorage.setItem('sbtv', {json.dumps(json.dumps({x: t[x] for x in ('token', 'mediaKey', 'shared', 'name')}))})")
    p = watch(ctx.new_page())
    scr = "[...document.querySelectorAll('#stage > .screen')].filter((s) => !s.hidden).pop()"

    def wait_js(expr, ms=10000):
        """Polls (wait_for_function would need eval, which the CSP blocks)."""
        for _ in range(ms // 100):
            if p.evaluate(expr):
                return
            p.wait_for_timeout(100)
        raise AssertionError(f"timed out waiting for: {expr}")

    def k(key, n=1):
        for _ in range(n):
            p.keyboard.press(key)
            p.wait_for_timeout(150)

    def shot(name):
        p.wait_for_timeout(700)
        p.screenshot(path=str(OUT / f"{name}.png"))

    def on():
        return p.evaluate("(document.querySelector('.dialog:not([aria-hidden]) .on') || [...document.querySelectorAll('.on')].filter((e) => e.offsetParent && !e.closest('.dialog[aria-hidden]')).pop() || document.body).textContent")

    def press(label, key="ArrowRight", most=12):
        """Moves until this is highlighted, then OK"""
        for _ in range(most):
            if label in on():
                k("Enter")
                return
            k(key)
        raise AssertionError(f"never got to {label} (on {on()!r})")

    def heads(sel):
        return p.evaluate(f"[...{scr}.querySelectorAll('{sel}')].map((x) => x.textContent)")

    p.goto(base + "/tv/" + ("?oldtv=1" if os.environ.get("TV_OLD") else ""))
    p.wait_for_selector(".rail .ri")
    p.wait_for_selector(".on")

    def library(label):
        for _ in range(12):
            if p.evaluate("!!document.querySelector('.rail .on')"):
                break
            k("ArrowLeft")
        k("ArrowUp", 8)
        press("Library", "ArrowDown")
        wait_js("document.querySelectorAll('.grid .card').length > 3")
        for _ in range(6):
            if p.evaluate("!!document.querySelector('.head .tabs .on')"):
                break
            k("ArrowUp")
        press(label)
        p.wait_for_timeout(500)

    # ---------- Collections ----------
    library("Collections")
    check(heads(".grid .t") == ["Harbor Lights Collection"], "Library > Collections")
    shot("110-tv-collections")
    k("ArrowDown")
    k("Enter")
    wait_js(f"{scr}.querySelectorAll('.lists .grid .card').length === 5")
    check("Play Moonlit Harbor" in on(), "a collection opens on Play")
    shot("111-tv-collection")
    press("Add to playlist")
    press("New playlist", "ArrowDown")
    p.wait_for_selector("#pl-name")
    p.keyboard.type("Rainy day")
    shot("112-tv-new-playlist")
    p.locator("button", has_text="Make it").click()
    wait_js("[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Added to Rainy day'))")
    check(heads(".hero h1")[-1] == "Harbor Lights Collection", "making a playlist puts the collection in it and comes back")
    k("ArrowDown", 2)
    k("ArrowRight")
    k("Enter")
    wait_js(f"{scr}.querySelector('.card.here')")
    row = p.evaluate("(() => { const r = document.querySelector('.card.here').closest('.row'); return r.querySelector('h2').textContent; })()")
    check(row == "Harbor Lights Collection", "a movie's page has its series")
    p.evaluate("document.querySelector('.card.here').closest('.row').scrollIntoView()")
    shot("113-tv-movie-series")
    k("Escape", 3)

    # ---------- Playlists ----------
    lists = call("/api/tv/playlists", **auth)[0]["items"]
    pid = lists[0]["id"]
    # Two short videos that really play go on top
    call(f"/api/tv/playlists/{pid}/add", {"kind": "movie", "id": 2}, **auth)
    call(f"/api/tv/playlists/{pid}/add", {"kind": "episode", "id": 403}, **auth)
    keys = [x["key"] for x in call(f"/api/tv/playlists/{pid}", **auth)[0]["items"]]
    call(f"/api/tv/playlists/{pid}/order", {"keys": keys[-2:] + keys[:-2]}, **auth)
    library("Playlists")
    check(heads(".grid .t") == ["New playlist", "Rainy day"], "Library > Playlists")
    shot("114-tv-playlists")
    k("ArrowDown")
    press("Rainy day")
    wait_js(f"{scr}.querySelectorAll('.lists .ep').length === 6")
    shot("115-tv-playlist")
    press("Change order or remove")
    k("ArrowDown", 2)
    check("Who Is Alive?" in on(), "the second one is highlighted")
    k("Enter")
    shot("116-tv-playlist-change")
    press("Move up", "ArrowDown")
    wait_js(f"{scr}.querySelector('.ep h3').textContent === 'Who Is Alive?'")
    check("Who Is Alive?" in on(), "it moved up, and is still highlighted")
    k("Enter")
    press("Move down", "ArrowDown")
    wait_js(f"{scr}.querySelector('.ep h3').textContent === 'Paddington in Peru'")
    k("ArrowDown", 5)
    k("Enter")
    press("Remove from playlist", "ArrowDown")
    wait_js(f"{scr}.querySelectorAll('.lists .ep').length === 5")
    check(True, "and the last one can be taken out")
    k("ArrowUp", 7)
    k("ArrowLeft", 5)
    check("Play" in on(), f"back up on Play ({on()})")
    k("Enter")
    wait_js("(document.querySelector('.player video') || {}).currentTime > 0.2", 15000)
    check("rainy day, 1 of 5" in p.inner_text(".osd .mono").lower(), f"it plays from the top ({p.inner_text('.osd .mono')})")
    p.evaluate("(() => { const v = document.querySelector('.player video'); v.currentTime = Math.max(0, v.duration - 0.4); })()")
    p.wait_for_selector(".upnext", timeout=15000)
    check("Severance · S2 · E3" in p.inner_text(".upnext"), "after the movie comes the episode")
    shot("117-tv-up-next")
    k("Enter")
    wait_js("(document.querySelector('.osd .mono') || {}).textContent.includes('2 of 5')", 15000)
    k("Escape")
    wait_js(f"{scr}.querySelector('.lists .ep')")
    check(True, "and Back goes to the playlist")
    k("ArrowUp", 7)
    press("Delete playlist")
    press("Delete playlist", "ArrowDown")
    wait_js(f"{scr}.querySelectorAll('.grid .card').length === 1")
    check(heads(".grid .t") == ["New playlist"], "deleting it goes back to the playlists")


try:
    _, cookie = call("/api/login", {"username": "tanner", "password": "correct-horse-battery"})
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        if not os.environ.get("TV_OLD") and not os.environ.get("TV_ONLY"):  # the web app is the same either way
            web(b)
            check(not errs, f"no errors on the web pages ({errs[:5]})")
        del errs[:]
        tv(b)
        check(not errs, f"no errors on the TV pages ({errs[:5]})")
        b.close()
finally:
    proc.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
