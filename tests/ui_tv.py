"""Browser check for the TV web app at /tv/ (what the Android TV / Fire TV app opens), driven with arrow keys.

Run:  python3 tests/ui_tv.py [out-dir]
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests" / "roku"))
from drive import art_png  # noqa: E402  (made-up posters, same as the Roku screenshots)

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def wait_js(page, expr, timeout=15000):
    """Polls an expression (wait_for_function would need eval, which our CSP rightly blocks)."""
    waited = 0
    while waited < timeout:
        if page.evaluate(expr):
            return True
        page.wait_for_timeout(200)
        waited += 200
    raise AssertionError(f"timed out waiting for: {expr}")


def focused_last(page):
    """The highlighted thing on the screen on top (hidden screens underneath can keep an old highlight)."""
    return page.evaluate("(() => { const o = [...document.querySelectorAll('.on')].filter((e) => e.offsetParent !== null).pop(); return o ? o.textContent.trim().slice(0, 40) : ''; })()")


def focused(page):
    return page.evaluate("(() => { const o = document.querySelector('.on'); return o ? o.textContent.trim().slice(0, 40) : ''; })()")


env = dict(os.environ, SB_MOCK_ART="1")
proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env=env)
info = json.loads(proc.stdout.readline())
base = info["base"]
errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx = b.new_context(viewport={"width": 1280, "height": 720})
        ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=art_png(r.request.url.rsplit("/", 1)[-1])))
        # YouTube isn't reachable from the tests: a plain page stands in for its player
        ctx.route("https://www.youtube-nocookie.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<body style='margin:0;background:#a33'></body>"))
        # The startup logo always finishes drawing, however fast the page is, and then gets out of the way
        p = ctx.new_page()
        p.goto(base + "/tv/")
        p.wait_for_timeout(1500)
        check(p.evaluate("!!document.querySelector('#splash:not(.out) img') && document.querySelector('#splash img').src.endsWith('/splash.svg')"), "the startup logo is still drawing after 1.5 s")
        p.wait_for_selector("#splash", state="detached", timeout=5000)
        check(p.is_visible(".code"), "then the first screen is there")
        p.reload()
        p.wait_for_selector("#splash", state="detached", timeout=2000)
        check(True, "a reload doesn't draw it again")
        p.close()
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        p = ctx.new_page()
        p.on("console", lambda m: errs.append(f"console: {m.text}") if m.type == "error" else None)
        p.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))

        def k(key, n=1):
            for _ in range(n):
                p.keyboard.press(key)
                p.wait_for_timeout(250)

        def shot(name):
            p.wait_for_timeout(600)
            p.screenshot(path=str(OUT / f"{name}.png"))

        # ---------- Linking ----------
        if os.environ.get("TV_OLD"):  # TV_OLD=1: as an older TV draws it (no gap in flex rows)
            p.goto(base + "/tv/?oldtv=1")
            check(p.evaluate("document.documentElement.classList.contains('nofgap')"), "older-TV spacing is on")
        else:
            p.goto(base + "/tv")
            check(p.url.endswith("/tv/"), "/tv sends you to /tv/")
        wait_js(p, "(() => { const c = document.querySelector('.code'); return c && c.textContent.includes('-') && !c.textContent.includes('·'); })()")
        check(bool(p.query_selector(".pair img")) or bool(p.query_selector("img.qr")), "setup code screen shows a QR code")
        shot("60-tv-pair")
        k("Enter")  # Sign in on the TV
        p.wait_for_selector("#tv-user")
        p.keyboard.type("tanner")
        k("Enter")
        p.keyboard.type("correct-horse-battery")
        k("Enter")
        # ---------- First time: picture, colour, then subtitles ----------
        p.wait_for_selector(".welcome .pic-pick.on")
        check("pick your picture" in p.inner_text(".welcome h1"), "first time on a TV asks for a profile picture")
        check("1 of 3" in p.inner_text(".welcome .kicker").lower(), "three welcome questions")
        k("ArrowRight", 4)
        check(p.evaluate("document.querySelector('.pic-pick.on').dataset.pic") == "fox", "arrows move across the pictures")
        k("ArrowDown")
        check(p.evaluate("document.querySelector('.pic-pick.on').dataset.pic") == "gamepad", "down goes to the next row of pictures")
        check(p.evaluate("document.querySelector('.pics .pic-pick').getAttribute('aria-label')") == "Just my first letter", "the first choice is just their first letter")
        k("ArrowDown")
        check(p.evaluate("!!document.querySelector('.bgs .bg-pick.on')"), "down again reaches the background colours")
        k("Enter")
        wait_js(p, "!!document.querySelector('.pics .pic-pick .avf img[src*=\"/avatars/line/\"]')")
        check(p.evaluate("document.querySelector('.bg-pick.sel') === document.querySelector('.bg-pick.on')"), "OK on a colour picks it and draws the pictures on it")
        shot("60a2-tv-welcome-picture-colour")
        k("ArrowUp")
        k("ArrowUp")
        k("ArrowUp")
        shot("60a-tv-welcome-picture")
        k("Enter")
        p.wait_for_selector(".welcome .swatch.on")
        k("Escape")
        p.wait_for_selector(".welcome .pic-pick.on")
        check(p.evaluate("document.querySelector('.pic-pick.on').dataset.pic") == "fox", "Back from the colour goes to the picture, on the one you picked")
        k("Enter")
        p.wait_for_selector(".welcome .swatch.on")
        check("pick your colour" in p.inner_text(".welcome h1").lower(), "then it asks for a colour")
        k("ArrowRight")
        check(p.evaluate("document.documentElement.dataset.theme") == "amber", "the page previews the colour you're on")
        shot("60b-tv-welcome")
        k("ArrowLeft")
        k("Enter")
        p.wait_for_selector(".welcome .choice.on")
        shot("60c-tv-welcome-subs")
        k("Escape")
        p.wait_for_selector(".welcome .swatch.on")
        check(True, "Back on subtitles goes back to the colour")
        k("Enter")
        p.wait_for_selector(".welcome .choice.on")
        k("ArrowDown")
        k("Enter")
        p.wait_for_selector(".rail")
        check(p.evaluate("localStorage.getItem('sbtv.subs')") == "eng", "the subtitle answer is kept on the TV")
        wait_js(p, "!!document.querySelector('.card.on')")
        check(p.evaluate("!!localStorage.getItem('sbtv')"), "signing in keeps a TV token")
        shot("61-tv-home")
        wait_js(p, "[...document.querySelectorAll('.row.sq h2')].some((x) => x.textContent === 'Recently added music')", 8000)
        check(True, "Home has a Recently added music row")
        wait_js(p, "[...document.querySelectorAll('.row h2')].some((x) => x.textContent === 'Trending')", 70000)
        tr = p.evaluate("(() => { const r = [...document.querySelectorAll('.row')].find((x) => x.querySelector('h2').textContent === 'Trending'); return [...r.querySelectorAll('.card')].map((c) => c.querySelector('.t').textContent + ':' + (c.querySelector('.badge') ? c.querySelector('.badge').textContent : '')); })()")
        check("Dune: Part Two:" in tr and "Paddington in Peru:Watch" in tr, f"Home has a Trending row, with what you have marked ({tr})")
        order = p.evaluate("[...document.querySelectorAll('.rows .row h2')].map((x) => x.textContent)")
        want = [t for t in ["Continue watching", "Recently added movies", "Recently added shows", "Watchlist"] if t in order]
        check([t for t in order if t in want] == want and len(want) >= 3, f"Home rows: Continue watching, Recently added, then Watchlist ({order})")
        check(p.locator(".rail .ri[data-id=profiles]").count() == 0, "no Who's watching item in the menu")
        saved = p.evaluate("fetch('/api/tv/me', { headers: { Authorization: 'Bearer ' + JSON.parse(localStorage.getItem('sbtv')).token } }).then((r) => r.json()).then((m) => m.user.avatar + '/' + m.pickAvatar)")
        check(saved == "fox/false", f"the picture is saved and not asked for again ({saved})")
        if p.evaluate("(() => { const r = document.querySelector('.card.on').closest('.row'); return r && r.querySelector('h2').textContent; })()") == "Continue watching":
            k("Enter")
            p.wait_for_selector(".details .hero h1")
            check(True, "OK on Continue watching opens the page, not the player")
            check(not p.query_selector(".player video"), "nothing starts playing")
            k("Escape")
            wait_js(p, "!!document.querySelector('.card.on')")
        else:
            check(False, "Home starts on Continue watching")
        k("ArrowDown")
        k("ArrowRight", 2)
        check(p.evaluate("!!document.querySelector('.card.on')"), "arrows move between posters on Home")

        # ---------- Library and a movie ----------
        k("ArrowLeft", 4)
        check(p.evaluate("!!document.querySelector('.rail .on')"), "Left from the first column opens the menu")
        k("ArrowDown", 3)
        k("Enter")
        wait_js(p, "!!document.querySelector('.grid .card.on')")
        shot("62-tv-library")
        k("ArrowRight", 2)
        k("Enter")
        p.wait_for_selector(".details .hero h1")
        shot("63-tv-details")
        k("Escape")
        wait_js(p, "!!document.querySelector('.grid .card.on')")
        # Paddington has a trailer and a featurette in its folder
        k("ArrowLeft")
        k("Enter")
        p.wait_for_selector(".details .hero h1")
        wait_js(p, "!!document.querySelector('.details [data-key=trailer]') && [...document.querySelectorAll('.details .row h2')].some(e => e.textContent === 'Trailers and extras')", 8000)
        check(p.evaluate("document.querySelectorAll('.details .card.wide').length") == 2, "the TV page lists the trailer and the featurette")
        # Watchlist: a title in the library goes on it and comes off again, and the highlight stays on the button
        for _ in range(4):
            if p.evaluate("(document.querySelector('.details .f.on') || {}).dataset?.key") == "watchlist":
                break
            k("ArrowRight")
        wl = "document.querySelector('.details [data-key=watchlist]')"
        check(p.evaluate(f"{wl}.textContent") == "Add to Watchlist", "a library title offers Add to Watchlist")
        k("Enter")
        wait_js(p, f"{wl} && {wl}.textContent === 'Remove from Watchlist' && {wl}.classList.contains('on')")
        p.screenshot(path=str(OUT / "tv-watchlist-button.png"))
        k("Enter")
        wait_js(p, f"{wl} && {wl}.textContent === 'Add to Watchlist' && {wl}.classList.contains('on')")
        wait_js(p, "!!document.querySelector('.details [data-key=trailer]')", 8000)
        for _ in range(5):
            if p.evaluate("(document.querySelector('.details .f.on') || {}).dataset?.key") == "trailer":
                break
            k("ArrowRight")
        check(p.evaluate("(document.querySelector('.details .f.on') || {}).dataset?.key") == "trailer", "Right along the buttons reaches Trailer")
        shot("63b-tv-extras")
        # After a few seconds the trailer file plays muted behind the page
        wait_js(p, "(() => { const v = document.querySelector('.details .backdrop video.pvw'); return v && v.muted && v.src.includes('/api/stream/extra/'); })()", 9000)
        check(True, "the trailer plays muted behind the movie page")
        wait_js(p, "!!document.querySelector('.details .backdrop .pvw.in')", 8000)
        shot("63c-tv-preview")
        k("Enter")
        p.wait_for_selector(".player video")
        check(p.evaluate("!document.querySelector('.details .backdrop .pvw')"), "the preview stops when the player opens")
        wait_js(p, "(() => { const v = document.querySelector('.player video'); return v && v.currentTime > 0.5; })()", 20000)
        check(True, "the trailer plays")
        k("Escape")
        p.wait_for_selector(".details .hero h1")
        k("Escape")
        wait_js(p, "!!document.querySelector('.grid .card.on')")
        check(True, "Back returns to the same spot in Library")

        # ---------- A show and the player ----------
        def with_markers(route):
            r = route.fetch()
            d = r.json()
            d["markers"] = {"intro": {"start": 1, "end": 8}, "credits": {"start": 14, "end": 20}}
            route.fulfill(response=r, json=d)
        p.route("**/api/tv/play/episode/*", with_markers)
        k("ArrowLeft")
        k("Enter")
        p.wait_for_selector(".details .hero h1")
        p.wait_for_timeout(500)
        check(p.locator('.details [data-key="watched"]').count() == 1, "the show page has Watched…")
        k("ArrowDown", 2)
        # The menu button on an episode marks it watched, and again marks it unwatched
        k("ContextMenu")
        wait_js(p, "!!document.querySelector('.ep.on .done')", 8000)
        check(True, "menu on an episode marks it watched")
        k("ContextMenu")
        wait_js(p, "!!document.querySelector('.ep.on') && !document.querySelector('.ep.on .done')", 8000)
        check(True, "and again marks it unwatched")
        # OK opens the episode's own page: who's in it, and the rest of its season
        k("Enter")
        wait_js(p, "!!document.querySelector('.screen:not([hidden]) h1.ep-title')", 8000)
        wait_js(p, "[...document.querySelectorAll('.screen:not([hidden]) .row h2')].some((e) => /^Season /.test(e.textContent))", 8000)
        p.wait_for_timeout(800)
        shot("63d-tv-episode")
        check(focused_last(p).startswith(("Play", "Resume")), f"an episode opens its page, on Play ({focused_last(p)})")
        k("Enter")
        p.wait_for_selector(".player video")
        wait_js(p, "(() => { const v = document.querySelector('.player video'); return v && v.currentTime > 0.5; })()", 20000)
        check(True, "an episode plays")
        shot("64-tv-player")
        # Skip intro (OK presses it), then Up next when the credits start
        wait_js(p, "!document.querySelector('.skipbtn').hidden", 8000)
        shot("64a-tv-skip-intro")
        k("Enter")
        wait_js(p, "document.querySelector('.player video').currentTime >= 7.5", 8000)
        check(True, "OK on Skip intro jumps past the intro")
        p.evaluate("document.querySelector('.player video').currentTime = 14.5")
        wait_js(p, "!!document.querySelector('.upnext') && /Up next in/.test(document.querySelector('.upnext').textContent)", 8000)
        shot("64b-tv-up-next")
        check(True, "Up next counts down when the credits start")
        k("ArrowRight")
        k("Enter")  # Watch credits
        wait_js(p, "!document.querySelector('.upnext')", 4000)
        k("Escape")  # to the episode, then the show, then the Library
        k("Escape")
        k("Escape")
        p.wait_for_timeout(800)

        # ---------- Music and Photos ----------
        k("ArrowLeft", 4)
        wait_js(p, "!!document.querySelector('.rail .on')")
        k("ArrowDown")  # Library → Music
        check(p.evaluate("document.querySelector('.rail .ri.on').dataset.id") == "music", "Music is in the menu when Navidrome is connected")
        k("Enter")
        wait_js(p, "!!document.querySelector('.rows.music .card.on')", 8000)
        check(p.inner_text(".rows.music .row h2") == "RECENTLY ADDED" or p.evaluate("document.querySelector('.rows.music .row h2').textContent") == "Recently added", "Music opens on Recently added")
        shot("68-tv-music")
        k("Enter")
        p.wait_for_selector(".album .song")
        check(p.evaluate("document.querySelector('.album .btn.on').textContent").strip().endswith("Play"), "an album opens on Play")
        k("Enter")
        wait_js(p, "!document.querySelector('.np').hidden && !!document.querySelector('.song.now')", 6000)
        check(True, "Play starts the album and marks the song playing")
        shot("69-tv-album")
        k("Escape")
        wait_js(p, "!!document.querySelector('.rows.music .card.on')")
        check(p.evaluate("!document.querySelector('.np').hidden"), "music keeps playing after leaving the album")
        p.keyboard.press("MediaPlayPause")
        wait_js(p, "document.querySelector('.np span').textContent.startsWith('Paused')")
        check(True, "Play/Pause on the remote pauses the music anywhere")
        k("ArrowLeft", 4)
        wait_js(p, "!!document.querySelector('.rail .on')")
        k("ArrowDown")  # Music → Photos
        k("Enter")
        wait_js(p, "!!document.querySelector('.phc.on')", 8000)
        wait_js(p, "[...document.querySelectorAll('.phc img')].slice(0, 7).every((i) => i.complete && i.naturalWidth > 0)", 8000)
        check(p.evaluate("document.querySelector('.phm').textContent") == "May 2026", "Photos opens on the newest month")
        shot("70-tv-photos")
        k("ArrowRight")
        k("Enter")
        wait_js(p, "(() => { const i = document.querySelector('.pv-pic img'); return i && i.complete && i.naturalWidth > 0; })()", 8000)
        first = p.evaluate("document.querySelector('.pv-info b').textContent")
        shot("71-tv-photo")
        k("ArrowRight")
        wait_js(p, f"document.querySelector('.pv-info b').textContent !== {first!r}")
        check(True, "Right moves to the next photo")
        p.keyboard.press("MediaPlayPause")
        wait_js(p, "document.querySelector('.screen:last-child').classList.contains('playing')")
        second = p.evaluate("document.querySelector('.pv-info b').textContent")
        wait_js(p, f"document.querySelector('.pv-info b').textContent !== {second!r}", 9000)
        check(True, "Play/Pause starts a slideshow that moves on by itself")
        k("Escape")
        wait_js(p, "!!document.querySelector('.phc.on')")
        # Albums
        k("ArrowUp", 2)
        k("ArrowRight")
        k("Enter")
        wait_js(p, "!!document.querySelector('.phbody .grid .card')", 8000)
        names = p.evaluate("[...document.querySelectorAll('.phbody .grid .card .t')].map((e) => e.textContent)")
        check("Trips" in names and "Garden" in names, f"one photo folder: its folders are the albums ({names})")
        k("ArrowDown")
        k("Enter")
        wait_js(p, "!!document.querySelector('.phalbum .head h1')", 8000)
        shot("72-tv-photo-album")
        k("Escape")
        p.wait_for_timeout(400)

        # ---------- Downloads (admin, own TV) ----------
        k("ArrowLeft", 4)
        wait_js(p, "!!document.querySelector('.rail .on')")
        k("ArrowDown")  # Photos → Downloads
        k("Enter")
        wait_js(p, "document.querySelectorAll('.dl').length > 0 || !document.querySelector('.dl-top .btn').hidden")
        p.wait_for_timeout(300)
        check(p.evaluate("!!document.querySelector('.rail .ri[data-id=downloads]')"), "an admin's own TV has Downloads in the menu")
        check(p.evaluate("document.querySelector('.dl-speed').textContent.length > 0"), f"Downloads shows the speed ({p.evaluate('document.querySelector(\".dl-speed\").textContent')})")
        shot("66-tv-downloads")
        p.keyboard.press("MediaPlayPause")
        wait_js(p, "document.querySelector('.dl-speed').textContent === 'Paused'")
        check(True, "Play/Pause pauses everything")
        shot("67-tv-downloads-paused")
        p.keyboard.press("MediaPlayPause")
        wait_js(p, "document.querySelector('.dl-speed').textContent !== 'Paused'")
        check(True, "and resumes it")
        # OK on a download: what to do with it, and removing asks once more
        k("Enter")
        wait_js(p, "!!document.querySelector('.dialog .list .btn')")
        opts = p.evaluate("[...document.querySelectorAll('.dialog .list .btn')].map((b) => b.textContent)")
        title = p.evaluate("document.querySelector('.dialog h2').textContent")
        check(opts[:3] == ["Pause", "Move to the top", "Remove"], f"OK on a download offers {opts}")
        k("ArrowDown", 2)
        k("Enter")
        wait_js(p, "[...document.querySelectorAll('.dialog .list .btn')].some((b) => b.textContent === 'Keep it')")
        shot("67b-tv-remove-download")
        k("Enter")
        wait_js(p, f"![...document.querySelectorAll('.dl h3')].some((e) => e.textContent === {title!r})")
        check(p.evaluate("document.activeElement.classList.contains('dl') || !!document.querySelector('.dl.on, .dl.focus')"), "it's gone, and the highlight stays in the list")

        # ---------- Search ----------
        k("ArrowLeft", 4)
        k("ArrowUp", 6)
        k("ArrowDown")
        k("Enter")
        p.wait_for_selector("#tv-search")
        p.keyboard.type("pad")
        p.wait_for_timeout(1500)
        check(p.evaluate("document.querySelectorAll('.card').length > 0"), "search finds something")
        shot("65-tv-search")
        # Music in the same search: an artist brings its albums
        p.fill("#tv-search", "radiohead")
        p.dispatch_event("#tv-search", "input")
        wait_js(p, "[...document.querySelectorAll('.row.sq .card .t')].map((x) => x.textContent).join('|') === 'In Rainbows|OK Computer'", 8000)
        check(True, "searching an artist shows its albums")
        shot("65b-tv-search-music")

        # ---------- Find releases (admin, own TV): from search, open the show, search the indexers, grab one ----------
        p.fill("#tv-search", "bear")
        p.dispatch_event("#tv-search", "input")
        wait_js(p, "[...document.querySelectorAll('.card .t')].some((x) => x.textContent === 'The Bear')", 8000)
        p.evaluate("(() => { const c = [...document.querySelectorAll('.card')].find((x) => x.querySelector('.t').textContent === 'The Bear'); c.click(); })()")
        wait_js(p, "!!document.querySelector('[data-key=releases]')", 8000)
        # No trailer file for The Bear: the Trailer button and the muted preview use YouTube
        wait_js(p, "!!document.querySelector('.details [data-key=trailer]')", 8000)
        wait_js(p, "(() => { const f = document.querySelector('.details .backdrop iframe.pvw'); return f && f.src.includes('/embed/bearTrailer1') && f.src.includes('mute=1'); })()", 9000)
        check(True, "a show without a trailer file previews its YouTube trailer, muted")
        p.wait_for_timeout(600)
        k("ArrowUp", 3)
        for _ in range(8):
            if focused_last(p) == "Find releases":
                break
            k("ArrowRight")
        check(focused_last(p) == "Find releases", f"({focused_last(p)}) an admin's own TV has Find releases on the show page")
        k("Enter")
        wait_js(p, "document.querySelectorAll('.rel-row').length > 0", 15000)
        check(p.evaluate("document.querySelector('.rel-tools .btn').textContent") == "Season 4", "Find releases opens on a season")
        check(p.evaluate("[...document.querySelectorAll('.rel-row')].every((r) => /Season pack/.test(r.textContent))"), "a season opens on its season packs")
        shot("73-tv-releases")
        k("ArrowDown")
        check(p.evaluate("document.querySelector('.rel-row.on') !== null"), "Down goes to the releases")
        k("Enter")
        wait_js(p, "!!document.querySelector('.dialog')")
        shot("74-tv-releases-grab")
        k("Enter")
        wait_js(p, "document.querySelector('.rel-row .dl-label').textContent === 'Grabbed'", 8000)
        check(True, "grabbing marks the release Grabbed")
        # Episodes: pick one episode from the list
        k("ArrowUp")
        k("ArrowRight")
        check(focused_last(p) == "Whole season", f"the second button picks an episode ({focused_last(p)})")
        k("Enter")
        wait_js(p, "!!document.querySelector('.picklist')")
        shot("75-tv-releases-episodes")
        k("ArrowDown", 2)
        k("Enter")
        wait_js(p, "document.querySelector('.rel .facts').textContent.includes('Episode 2')", 8000)
        wait_js(p, "document.querySelectorAll('.rel-row').length > 0", 8000)
        check(True, "picking an episode searches for just that episode")
        k("Escape")
        k("Escape")
        p.wait_for_timeout(600)
        # Not in the library: add it without searching and go straight to its releases
        wait_js(p, "!!document.querySelector('#tv-search')", 8000)
        p.fill("#tv-search", "shrinking")
        p.dispatch_event("#tv-search", "input")
        wait_js(p, "[...document.querySelectorAll('.card .t')].some((x) => x.textContent === 'Shrinking')", 8000)
        p.evaluate("(() => { const c = [...document.querySelectorAll('.card')].find((x) => x.querySelector('.t').textContent === 'Shrinking'); c.click(); })()")
        # A title that isn't in the library has a page of its own
        wait_js(p, "(() => { const b = [...document.querySelectorAll('.screen:not([hidden]) .actions .btn')]; return b.length === 3; })()", 8000)
        check(p.evaluate("[...document.querySelectorAll('.actions .btn')].map((b) => b.textContent).join('|')") == "Add to Watchlist|Add and pick a release|Trailer", "a title you don't have opens a page: add it, pick a release, or watch the trailer")
        check(p.evaluate("document.querySelector('.details h1').textContent") == "Shrinking" and p.evaluate("document.querySelector('.details .chip').textContent") == "Not in your library", "the page says it's not in the library")
        shot("65b-tv-title")
        # Someone in its cast: OK opens what else they're in, and Back returns to the same face
        k("ArrowDown")
        check(focused_last(p).startswith("Ada Brooks"), f"Down from the buttons reaches the cast ({focused_last(p)})")
        k("Enter")
        wait_js(p, "[...document.querySelectorAll('.who-page .row h2')].map((e) => e.textContent).join('|') === 'In your library|Movies|Shows'", 8000)
        check(focused_last(p).startswith("Back to the Future"), f"their page starts on the best known title you have ({focused_last(p)})")
        shot("65d-tv-person")
        k("ArrowDown", 2)
        check(focused_last(p).startswith("Shrinking"), f"Down goes through the rows ({focused_last(p)})")
        shot("65e-tv-person-shows")
        k("Escape")
        p.wait_for_timeout(500)
        check(focused_last(p).startswith("Ada Brooks"), f"Back returns to the cast ({focused_last(p)})")
        k("ArrowUp")
        k("ArrowLeft", 2)
        # Its trailer, before it's even on the list
        k("ArrowRight", 2)
        k("Enter")
        wait_js(p, "(() => { const f = document.querySelector('.ytv iframe'); return f && f.src.includes('/embed/trailShrnk22'); })()", 8000)
        check(True, "Trailer plays a show's trailer from its page")
        shot("65c-tv-trailer")
        k("Escape")
        wait_js(p, "!document.querySelector('.ytv') && !!document.querySelector('.details .actions')", 4000)
        check(True, "Back closes the trailer")
        p.wait_for_timeout(800)
        k("ArrowLeft", 1)
        check(focused_last(p) == "Add and pick a release", f"the page keeps its buttons after the trailer ({focused_last(p)})")
        k("Enter")
        wait_js(p, "!!document.querySelector('.rel h1') && document.querySelector('.rel h1').textContent === 'Shrinking'", 10000)
        wait_js(p, "!!document.querySelector('.rel-tools .btn') && document.querySelector('.rel-tools .btn').textContent.startsWith('Season')", 10000)
        check(True, "Add and pick a release opens Find releases for the new show, on a season")
        shot("76-tv-releases-new")

        # Watchlist: the menu key on a title opens Find releases
        k("Escape")
        p.wait_for_timeout(1500)
        check(p.evaluate("document.querySelector('.details h1').textContent") == "Shrinking" and p.evaluate("!document.querySelector('.details .btn[data-key=add]')"), "Back from its releases lands on its library page, now that it's in Sonarr")
        k("Escape")
        p.wait_for_timeout(800)
        p.evaluate("document.querySelector('.rail .ri[data-id=list]').click()")
        wait_js(p, "document.querySelectorAll('.grid .card').length > 0", 8000)
        k("ArrowDown")
        k("ArrowRight")
        wait_js(p, "!!document.querySelector('.grid .card.on')", 4000)
        p.keyboard.press("ContextMenu")
        wait_js(p, "!!document.querySelector('.rel h1') && document.querySelector('.rel h1').textContent.length > 0", 10000)
        check(True, f"the menu key on a Watchlist title opens Find releases ({p.evaluate('document.querySelector(\".rel h1\").textContent')})")
        shot("77-tv-list-menu-releases")

        # Settings: their own name, typed on the TV
        k("Escape")
        p.wait_for_timeout(800)
        p.evaluate("document.querySelector('.rail .ri[data-id=settings]').click()")
        wait_js(p, "!!document.querySelector('.namebtn')", 4000)
        shot("78-tv-settings")
        p.evaluate("document.querySelector('.namebtn').click()")
        wait_js(p, "!!document.querySelector('#tv-name')", 4000)
        check(p.evaluate("document.querySelector('#tv-name').value") == "Tanner", "the name box starts with their name")
        p.evaluate("document.querySelector('#tv-name').value = ''")
        p.focus("#tv-name")
        p.keyboard.type("Captain T")
        shot("79-tv-name")
        p.evaluate("[...document.querySelectorAll('.signin .btn')].find((b) => b.textContent === 'Save').click()")
        wait_js(p, "!!document.querySelector('.namebtn b') && document.querySelector('.namebtn b').textContent === 'Captain T'", 6000)
        check(p.evaluate("document.querySelector('.rail .who').textContent") == "Captain T", "the new name shows in the menu and Settings")
        shot("79b-tv-name-saved")

        check(not errs, f"no errors {errs}")
        b.close()
finally:
    proc.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
