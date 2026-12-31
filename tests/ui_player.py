"""Browser check for stage 2: library, video player, books and the audiobook player.

Run:  python3 tests/ui_player.py [out-dir]
"""
import json
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []



# Seerr hands out TMDB poster addresses (on the admin's dashboard); answer them locally
def _png(w, h, rgb):
    import struct, zlib
    row = b"\x00" + bytes(rgb) * w
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(row * h)) + chunk(b"IEND", b"")


GREY_PNG = _png(20, 30, (52, 60, 74))


def tmdb_stub(ctx):
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/png", body=GREY_PNG))
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")  # no waiting for the startup logo to draw
    return ctx


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def watch(page, label):
    errs = []
    page.on("console", lambda m: errs.append(f"{label}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append(f"{label} pageerror: {e}"))
    return errs


def wait_js(page, expr, timeout=15000):
    """Polls an expression (wait_for_function would need eval, which our CSP rightly blocks)."""
    waited = 0
    while waited < timeout:
        if page.evaluate(expr):
            return True
        page.wait_for_timeout(200)
        waited += 200
    raise AssertionError(f"timed out waiting for: {expr}")


def sign_in(page, base, user, pw):
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_role("link", name="Library", exact=True)).to_be_visible()


# A pretend Google Cast library: enough of cast.framework and chrome.cast for SignalBox's player,
# with a pretend "Living Room TV" whose state the test sets through window.__cast
FAKE_CAST = """
(() => {
  const L = {}; const on = (t, f) => { (L[t] = L[t] || []).push(f); }; const off = (t, f) => { L[t] = (L[t] || []).filter((x) => x !== f); };
  const fire = (t, e) => (L[t] || []).slice().forEach((f) => f(e));
  const st = window.__cast = { loads: [], session: null, players: [], ended: 0 };
  const media = { session: null };
  const session = {
    getCastDevice: () => ({ friendlyName: 'Living Room TV' }),
    getMediaSession: () => media.session,
    loadMedia: (req) => { st.loads.push(req); media.session = { media: req.media, editTracksInfo: (r, ok) => { st.tracks = r.activeTrackIds; ok(); } }; return Promise.resolve(); },
  };
  const ctx = {
    setOptions: (o) => { st.options = o; },
    getCastState: () => (st.session ? 'CONNECTED' : 'NOT_CONNECTED'),
    getCurrentSession: () => st.session,
    addEventListener: on, removeEventListener: off,
    requestSession: () => { st.session = session; fire('caststatechanged', {}); fire('sessionstatechanged', { sessionState: 'SESSION_STARTED' }); return Promise.resolve(); },
    endCurrentSession: () => { st.session = null; media.session = null; st.ended += 1; fire('caststatechanged', {}); fire('sessionstatechanged', { sessionState: 'SESSION_ENDED' }); },
  };
  function RemotePlayer() { this.currentTime = 0; this.duration = 0; this.isPaused = false; this.playerState = null; st.players.push(this); }
  function RemotePlayerController(p) { this.p = p; this.l = []; st.ctl = this; }
  RemotePlayerController.prototype.addEventListener = function (t, f) { this.l.push(f); };
  RemotePlayerController.prototype.removeEventListener = function (t, f) { this.l = this.l.filter((x) => x !== f); };
  RemotePlayerController.prototype.playOrPause = function () { this.p.isPaused = !this.p.isPaused; this.l.forEach((f) => f({})); };
  RemotePlayerController.prototype.seek = function () { st.seeks = (st.seeks || 0) + 1; this.l.forEach((f) => f({})); };
  st.tick = (fields) => { const p = st.players[st.players.length - 1]; Object.assign(p, fields); st.ctl.l.forEach((f) => f({})); };
  window.cast = { framework: {
    CastContext: { getInstance: () => ctx },
    CastState: { NO_DEVICES_AVAILABLE: 'NO_DEVICES_AVAILABLE', NOT_CONNECTED: 'NOT_CONNECTED', CONNECTED: 'CONNECTED' },
    SessionState: { SESSION_STARTED: 'SESSION_STARTED', SESSION_RESUMED: 'SESSION_RESUMED', SESSION_ENDED: 'SESSION_ENDED' },
    CastContextEventType: { CAST_STATE_CHANGED: 'caststatechanged', SESSION_STATE_CHANGED: 'sessionstatechanged' },
    RemotePlayer, RemotePlayerController, RemotePlayerEventType: { ANY_CHANGE: 'anyChanged' },
  } };
  function MediaInfo(id, type) { this.contentId = id; this.contentType = type; }
  function Track(id, type) { this.trackId = id; this.type = type; }
  function LoadRequest(m) { this.media = m; }
  function GenericMediaMetadata() {}
  function Image(u) { this.url = u; }
  function EditTracksInfoRequest(ids) { this.activeTrackIds = ids; }
  window.chrome = window.chrome || {};
  window.chrome.cast = { Image, AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' }, media: {
    DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845', MediaInfo, Track, LoadRequest, GenericMediaMetadata, EditTracksInfoRequest,
    TrackType: { TEXT: 'TEXT' }, TextTrackType: { SUBTITLES: 'SUBTITLES' }, StreamType: { BUFFERED: 'BUFFERED' },
    HlsSegmentFormat: { TS: 'ts' }, HlsVideoSegmentFormat: { MPEG2_TS: 'mpeg2_ts' },
  } };
  setTimeout(() => window.__onGCastApiAvailable(true), 50);
})();
"""


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
info = json.loads(proc.stdout.readline())
base = info["base"]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        # ---------- Mom on a laptop ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 860}))
        page = ctx.new_page()
        errs = watch(page, "mom")
        sign_in(page, base, "mom", "mom-password-1")
        expect(page.locator("#books .li").first).to_be_visible()
        cw = page.locator("section").filter(has=page.get_by_role("heading", name="Continue watching"))
        expect(cw.locator(".pcard")).to_have_count(2)
        expect(cw).to_contain_text("Up next")
        # Like Plex: the card opens the page, the round play button on the poster plays
        hrefs = cw.locator("a.pcard").evaluate_all("els => els.map(e => e.getAttribute('href'))")
        check(all(h.startswith("#/movie/") or h.startswith("#/episode/") for h in hrefs), f"Continue watching cards open the movie or episode page ({hrefs})")
        check(cw.locator("a.pplay").count() == 2 and cw.locator("a.pplay").first.get_attribute("href").startswith("#/watch/"), "each card has a play button that plays")
        page.wait_for_timeout(600)
        page.screenshot(path=str(OUT / "20-dashboard-continue.png"), full_page=True)

        page.get_by_role("link", name="Library", exact=True).click()
        expect(page.locator(".pgrid .pcard")).to_have_count(5)  # All: movies and shows together
        expect(page.locator("#lib-count")).to_have_text("3 movies · 2 shows")
        page.get_by_role("button", name="Movies").click()
        expect(page.locator(".pgrid .pcard")).to_have_count(3)
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT / "21-library.png"), full_page=True)

        # Converting is a quiet chip that explains itself when tapped, not a big box
        page.goto(base + "/#/movie/5")
        tip = page.get_by_role("button", name="Converts while playing")
        expect(tip).to_be_visible()
        expect(page.locator(".tipbox")).to_be_hidden()
        tip.click()
        expect(tip).to_have_attribute("aria-expanded", "true")
        expect(page.locator(".tipbox")).to_contain_text("converts this one")
        page.goto(base + "/#/movie/6")
        page.get_by_role("button", name="Converts while playing").click()
        expect(page.locator(".tipbox")).to_contain_text("Dolby Digital Plus")
        page.goto(base + "/#/movie/2")
        expect(page.get_by_role("link", name="Resume at 41:40")).to_be_visible()
        expect(page.get_by_role("heading", name="Paddington in Peru")).to_be_visible()
        expect(page.locator(".drow .person")).to_have_count(7)  # the cast row
        expect(page.get_by_role("button", name="More actions")).to_have_count(0)  # members get no admin menu
        page.screenshot(path=str(OUT / "22-movie.png"), full_page=True)

        # Someone in the cast: a page with what else they're in, in the library or not
        page.locator(".drow .person").first.click()
        expect(page.get_by_role("heading", name="Ada Brooks")).to_be_visible()
        expect(page.locator("section[aria-label='In your library'] .pcard")).to_have_count(4)
        expect(page.locator("section[aria-label='Movies'] .pcard")).to_have_count(3)
        page.screenshot(path=str(OUT / "22b-person.png"), full_page=True)
        page.locator("section[aria-label='Shows'] .pcard").first.click()
        expect(page.get_by_role("heading", name="Shrinking")).to_be_visible()
        expect(page.get_by_role("button", name="Add to Watchlist")).to_be_visible()
        page.locator(".drow a.person").first.click()
        expect(page.get_by_role("heading", name="Ada Brooks")).to_be_visible()
        check(True, "cast members open their page, and its titles open theirs")
        page.goto(base + "/#/movie/2")
        expect(page.get_by_role("heading", name="Paddington in Peru")).to_be_visible()

        # Play from the start (the test clip is 20 seconds)
        page.get_by_role("link", name="Start over").click()
        video = page.locator("video")
        expect(video).to_be_visible()
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 1.5", 15000)
        check(True, "the movie plays")
        # Hovering the seek bar shows a preview picture and the time there
        box = page.locator(".vbar input.range").first.bounding_box()
        page.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] / 2)
        expect(page.locator(".vprev")).to_be_visible()
        expect(page.locator(".vprev span")).to_have_text("0:10")
        wait_js(page, "document.querySelector('.vprev img').complete && document.querySelector('.vprev img').naturalWidth > 0", 10000)
        check(True, "seek bar shows a preview picture")
        # Subtitles from the .srt next to the file, drawn over the picture
        page.evaluate("document.querySelector('video').pause()")
        expect(page.get_by_label("Subtitles")).to_be_visible()
        page.get_by_label("Subtitles").select_option(label="English")
        page.evaluate("document.querySelector('video').currentTime = 1.8")
        expect(page.locator(".vcap")).to_have_text("A bear from Peru")
        check(page.locator(".vcap .cue-b").inner_text() == "Peru", "bold text in a cue stays bold")
        page.evaluate("document.querySelector('video').currentTime = 6")
        expect(page.locator(".vcap")).to_have_text("")
        page.evaluate("document.querySelector('video').currentTime = 1.8")
        expect(page.locator(".vcap")).to_have_text("A bear from Peru")
        check(True, "subtitles show at the right moments")
        page.screenshot(path=str(OUT / "23-player.png"))
        page.mouse.move(400, 400)
        page.keyboard.press("ArrowRight")
        t = page.evaluate("document.querySelector('video').currentTime")
        check(t > 9, f"arrow key skips ahead ({t:.1f}s)")
        page.evaluate("document.querySelector('video').pause()")
        page.wait_for_timeout(500)
        page.get_by_role("link", name="Back").click()
        expect(page.get_by_role("heading", name="Paddington in Peru")).to_be_visible()
        expect(page.get_by_text("% watched ·")).to_be_visible()  # saved where she stopped (the test clip is short)

        # A show: the next episode after the one she finished, then "Up next"
        page.goto(base + "/#/show/10")
        expect(page.get_by_role("link", name="Play S4 · E2")).to_be_visible()
        # Its cast comes a moment later, and opens people's pages like on a movie
        expect(page.locator("section[aria-label='Cast'] a.person")).to_have_count(4)
        page.screenshot(path=str(OUT / "24-show.png"), full_page=True)
        page.locator("section[aria-label='Cast'] a.person").first.click()
        expect(page.get_by_role("heading", name="Theo Lindqvist")).to_be_visible()
        expect(page.locator("section[aria-label='In your library'] .pcard")).to_have_count(1)
        page.get_by_role("link", name="← Back").click()
        # Show → season → episodes
        page.locator(".drow .pcard").filter(has_text="Season 4").click()
        expect(page.get_by_role("heading", name="Season 4")).to_be_visible()
        rows = page.locator(".elist .erow")
        expect(rows).to_have_count(3)
        expect(rows.nth(0)).to_contain_text("Watched")
        expect(rows.nth(1)).to_contain_text("Up next")
        expect(rows.nth(1)).to_have_attribute("href", "#/episode/302")
        expect(page.get_by_role("link", name="Play episode 2, Worms")).to_have_attribute("href", "#/watch/episode/302")
        page.screenshot(path=str(OUT / "24b-season.png"), full_page=True)
        # The row opens the episode's own page
        rows.nth(1).click()
        expect(page.get_by_role("heading", name="Worms")).to_be_visible()
        expect(page.locator("section[aria-label='Guest stars'] .person")).to_have_count(2)
        expect(page.locator("section[aria-label='Cast'] .person")).to_have_count(4)
        expect(page.locator(".ecrew")).to_have_text("Directed by June Castellan · Written by Mara Okafor")
        expect(page.locator(".eprow .xcard")).to_have_count(3)
        expect(page.locator(".eprow .xcard[aria-current]")).to_contain_text("Worms")
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "24c-episode.png"), full_page=True)
        page.get_by_role("button", name="Mark watched", exact=True).click()
        page.get_by_role("button", name="Mark unwatched", exact=True).click()
        expect(page.get_by_role("button", name="Mark watched", exact=True)).to_be_visible()
        page.get_by_role("link", name="Next ›").click()
        expect(page.get_by_role("heading", name="Scallops")).to_be_visible()
        expect(page.get_by_role("link", name="Next ›")).to_have_count(0)
        check(True, "episodes have their own page, with guest stars, crew and the rest of the season")
        page.get_by_role("link", name="← Season 4").click()
        expect(page.get_by_role("heading", name="Season 4")).to_be_visible()
        page.get_by_role("link", name="← The Bear").click()
        page.get_by_role("link", name="Play S4 · E2").click()
        wait_js(page, "document.querySelector('video') && document.querySelector('video').readyState >= 1", 15000)
        page.evaluate("const v=document.querySelector('video'); v.currentTime = v.duration - 3")
        expect(page.locator(".upnext")).to_contain_text("S4 · E3")
        page.screenshot(path=str(OUT / "25-up-next.png"))
        page.get_by_role("link", name="Back").click()

        # Skip intro, Up next when the credits start, and "Are you still watching?" (markers made up for the short clip)
        def with_markers(route):
            r = route.fetch()
            d = r.json()
            d["markers"] = {"intro": {"start": 1, "end": 8}, "credits": {"start": 14, "end": 20}}
            route.fulfill(response=r, json=d)
        page.route("**/api/play/episode/302?*", with_markers)
        page.goto(base + "/#/watch/episode/302")
        expect(page.locator(".vskip")).to_have_text("Skip intro", timeout=15000)
        page.screenshot(path=str(OUT / "25a-skip-intro.png"))
        page.locator(".vskip").click()
        wait_js(page, "document.querySelector('video').currentTime >= 7.5", 8000)
        check(True, "Skip intro jumps past the intro")
        expect(page.locator(".vskip")).to_be_hidden()
        page.evaluate("const v=document.querySelector('video'); v.currentTime = 14.5")
        expect(page.locator(".upnext")).to_contain_text("Up next in", timeout=8000)
        expect(page.locator(".upnext")).to_contain_text("Watch credits")
        page.screenshot(path=str(OUT / "25b-up-next-credits.png"))
        page.get_by_role("button", name="Watch credits").click()
        expect(page.locator(".upnext")).to_have_count(0)
        # Three in a row with nobody touching anything: ask first
        page.evaluate("sessionStorage.setItem('sb.chain', '3')")
        page.goto(base + "/#/library")
        page.goto(base + "/#/watch/episode/302")
        wait_js(page, "document.querySelector('video') && document.querySelector('video').readyState >= 1", 15000)
        page.evaluate("const v=document.querySelector('video'); v.currentTime = 14.5")
        page.wait_for_timeout(1200)
        check(page.locator(".upnext").count() == 0, "no countdown when it's time to ask")
        page.evaluate("const v=document.querySelector('video'); v.currentTime = v.duration - 1")
        expect(page.locator(".upnext.still")).to_contain_text("Are you still watching?", timeout=8000)
        page.screenshot(path=str(OUT / "25c-still-watching.png"))
        page.get_by_role("button", name="Keep watching").click()
        expect(page).to_have_url(re.compile(r"#/watch/episode/303"))
        check(page.evaluate("sessionStorage.getItem('sb.chain')") == "0", "answering resets the count")
        page.unroute("**/api/play/episode/302?*")
        page.goto(base + "/#/show/10")

        # Converting: Dolby Digital Plus audio (Chrome can't), then an old XviD .avi
        page.goto(base + "/#/movie/6")
        expect(page.locator(".chip.tip")).to_contain_text("Converts while playing")
        page.get_by_role("link", name="Play", exact=True).click()
        expect(page.locator(".watch .chip")).to_have_text("Converting audio")
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 1.5", 20000)
        check(True, "Dolby Digital Plus file plays with converted audio")
        page.get_by_label("Audio track").select_option(label="Español · AAC · Mono")
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 0.8", 20000)
        check(True, "switching audio track keeps playing")
        # Skip far ahead: the conversion restarts at the new spot and the clock shows the real time
        page.evaluate("const r=document.querySelector('.vbar input.range'); r.value='750'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change'))")
        wait_js(page, "(() => { const t = document.querySelector('.vtime').textContent; return /^0:1[5-9]/.test(t); })()", 20000)
        check(True, "seeking in a converted stream lands at the right time")
        # Subtitles inside the file stay in step on a converted stream that starts partway in
        page.get_by_label("Subtitles").select_option(label="English · SDH")
        page.evaluate("const r=document.querySelector('.vbar input.range'); r.value='275'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change'))")
        expect(page.locator(".vcap")).to_have_text("Second line", timeout=20000)
        check(True, "subtitles line up on a converted stream after seeking")
        page.mouse.move(500, 300)
        page.screenshot(path=str(OUT / "32-converting-audio.png"))
        page.goto(base + "/#/watch/movie/5")
        expect(page.locator(".watch .chip")).to_contain_text("Converting · ")
        wait_js(page, "document.querySelector('video') && document.querySelector('video').currentTime > 1.5", 30000)
        check(True, "old XviD file plays fully converted")
        page.mouse.move(500, 300)
        page.screenshot(path=str(OUT / "33-converting-video.png"))
        page.goto(base + "/#/library")

        # Books
        page.get_by_role("link", name="Books").first.click()
        expect(page.locator(".pgrid .pcard")).to_have_count(3)
        page.screenshot(path=str(OUT / "26-books.png"), full_page=True)
        page.locator(".pgrid .pcard").filter(has_text="Project Hail Mary").click()
        expect(page.get_by_role("heading", name="Chapters")).to_be_visible()
        page.get_by_role("button", name="▶ Play").click()
        expect(page.locator("#player .mini")).to_be_visible()
        wait_js(page, "document.querySelector('#player .vtime') && document.querySelector('#player .vtime').textContent !== '0:00'", 15000)
        page.locator(".chap").nth(2).click()  # chapter 3 is in the second file
        page.wait_for_timeout(1500)
        expect(page.locator("#player .ch")).to_have_text("Chapter 3")
        page.screenshot(path=str(OUT / "27-book-playing.png"), full_page=True)
        # Keeps playing while she moves around
        page.get_by_role("link", name="Watchlist").click()
        expect(page.get_by_role("heading", name="Watchlist")).to_be_visible()
        before = page.locator("#player .vtime").first.inner_text()
        page.wait_for_timeout(2200)
        after = page.locator("#player .vtime").first.inner_text()
        check(before != after, f"book keeps playing across pages ({before} → {after})")
        page.screenshot(path=str(OUT / "28-mini-player.png"))
        check(not errs, f"mom: no errors {errs}")
        ctx.close()

        # ---------- Phone ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True))
        page = ctx.new_page()
        errs = watch(page, "phone")
        sign_in(page, base, "mom", "mom-password-1")
        page.goto(base + "/#/library")
        expect(page.locator(".pgrid .pcard").first).to_be_visible()
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT / "29-phone-library.png"), full_page=True)
        w = page.evaluate("document.scrollingElement.scrollWidth")
        check(w <= 391, f"phone library: no sideways scroll ({w})")
        page.goto(base + "/#/book/li_2")
        page.get_by_role("button", name="▶ Resume at 0:20").click()
        expect(page.locator("#player .mini")).to_be_visible()
        page.wait_for_timeout(800)
        page.screenshot(path=str(OUT / "30-phone-book.png"), full_page=False)
        w = page.evaluate("document.scrollingElement.scrollWidth")
        check(w <= 391, f"phone book: no sideways scroll ({w})")
        # Quality can be lowered on a phone (for watching away from home), and it's remembered
        # (the test clips are tiny, so pretend this one is 1080p to get choices)
        def as_1080(route):
            r = route.fetch()
            d = r.json()
            d["video"]["height"] = 1080
            route.fulfill(response=r, json=d)
        page.route("**/api/play/movie/6?*", as_1080)
        page.goto(base + "/#/watch/movie/6")
        q = page.get_by_label("Quality")
        expect(q).to_be_visible()
        q.select_option(label="480p · 2 Mbps")
        page.wait_for_timeout(500)
        page.goto(base + "/#/library")
        page.goto(base + "/#/watch/movie/6")
        expect(page.get_by_label("Quality")).to_have_value("480")
        page.screenshot(path=str(OUT / "30-phone-player.png"))
        w = page.evaluate("document.scrollingElement.scrollWidth")
        check(w <= 391, f"phone player: no sideways scroll ({w})")
        page.evaluate("localStorage.removeItem('sb.quality')")
        page.unroute("**/api/play/movie/6?*")
        for path, name in (("/#/movie/2", "movie"), ("/#/show/10", "show"), ("/#/show/10/season/4", "season"), ("/#/episode/302", "episode")):
            page.goto(base + path)
            expect(page.locator(".dhero h1")).to_be_visible()
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / f"30-phone-{name}.png"), full_page=True)
            w = page.evaluate("document.scrollingElement.scrollWidth")
            check(w <= 391, f"phone {name} page: no sideways scroll ({w})")
        check(not errs, f"phone: no errors {errs}")
        ctx.close()

        # ---------- Admin: Settings → Video playback ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "admin")
        sign_in(page, base, "tanner", "correct-horse-battery")
        # The admin's ⋯ menu talks to Radarr
        page.goto(base + "/#/movie/2")
        expect(page.get_by_role("region", name="More like this").locator(".pcard").filter(has_text="Back to the Future")).to_have_attribute("href", "#/movie/5")
        # Trailers and extras from the movie's folder: a Trailer button and a row
        wait_js(page, "!!document.querySelector('.dback video.pvw')", 9000)
        check(True, "a movie's trailer starts behind its page")
        for path in ("show/10", "title/show/397424"):
            page.goto(base + "/#/" + path)
            expect(page.locator(".dhero h1")).not_to_have_text("Paddington in Peru")
            page.wait_for_timeout(5500)
            check(page.locator(".pvw").count() == 0, f"nothing starts by itself on {path}")
        page.goto(base + "/#/show/10")
        expect(page.locator(".dbtns").get_by_role("button", name="Trailer")).to_be_visible()
        page.goto(base + "/#/movie/2")
        extras = page.get_by_role("region", name="Trailers and extras")
        expect(extras.locator(".xcard")).to_have_count(2)
        expect(extras.locator(".xcard").first).to_contain_text("Official Trailer")
        trailer = page.locator(".dbtns").get_by_role("link", name="Trailer")
        expect(trailer).to_be_visible()
        page.screenshot(path=str(OUT / "45-extras.png"), full_page=True)
        trailer.click()
        expect(page).to_have_url(re.compile(r"#/watch/extra/m2-[0-9a-f]{12}$"))
        expect(page.locator(".vtop h1")).to_have_text("Paddington in Peru")
        expect(page.locator(".vtop .sub")).to_have_text("Trailer · Official Trailer")
        wait_js(page, "(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.5; })()")
        page.screenshot(path=str(OUT / "45-trailer-playing.png"))
        page.go_back()
        expect(page.locator(".dhero h1")).to_have_text("Paddington in Peru")
        page.get_by_role("button", name="More actions").click()
        expect(page.get_by_role("menuitem", name="Open in Radarr ↗")).to_have_attribute("href", re.compile(r"/movie/516729$"))
        page.get_by_role("menuitem", name="Search automatically").click()
        expect(page.locator(".toast").filter(has_text="Radarr is searching for it")).to_be_visible()
        expect(page.get_by_role("menu")).to_be_hidden()
        page.goto(base + "/#/show/10/season/4")
        page.get_by_role("button", name="More actions").click()
        page.keyboard.press("Escape")
        expect(page.get_by_role("menu")).to_be_hidden()
        # Find releases: search the indexers by hand, season packs first, grab one
        page.get_by_role("button", name="More actions").click()
        page.get_by_role("menuitem", name="Find releases…").click()
        dlg = page.locator("dialog.rel")
        expect(dlg).to_be_visible()
        expect(dlg.locator(".rel-status")).to_contain_text("Asking your indexers")
        expect(dlg.locator(".rel-row").first).to_be_visible(timeout=15000)
        expect(dlg.locator(".rel-status")).to_contain_text("5 releases · 3 season packs")
        expect(dlg.get_by_role("button", name="Season packs · 3")).to_have_attribute("aria-pressed", "true")
        expect(dlg.locator(".rel-row")).to_have_count(3)
        expect(dlg.locator(".rel-row").first).to_contain_text("Smallest pack")
        expect(dlg.locator(".rel-row.bad .rel-why")).to_contain_text("480p is not wanted")
        expect(dlg.locator(".rel-foot")).to_contain_text("Every episode one by one")
        page.screenshot(path=str(OUT / "35-find-releases.png"))
        dlg.get_by_label("Quality").select_option("2160")
        expect(dlg.locator(".rel-row")).to_have_count(1)
        dlg.get_by_label("Quality").select_option("all")
        dlg.get_by_label("Hide rejected").check()
        expect(dlg.locator(".rel-row")).to_have_count(2)
        dlg.get_by_role("button", name="Episodes · 2").click()
        expect(dlg.locator(".rel-row")).to_have_count(2)
        # One episode: its own search
        dlg.get_by_role("button", name="Episode 5, Replicants, missing").click()
        expect(dlg.locator(".rel-status")).to_contain_text("1 release")
        expect(dlg.locator(".rel-row")).to_have_count(1)
        page.screenshot(path=str(OUT / "35b-find-one-episode.png"))
        first = dlg.locator(".rel-row").first
        first.get_by_role("button", name="Grab").click()
        first.get_by_role("button", name="Yes, grab it").click()
        expect(first.locator(".ok-line")).to_contain_text("Grabbed")
        expect(page.locator(".toast").filter(has_text="Sonarr sent it")).to_be_visible()
        dlg.get_by_role("button", name="Whole season").click()
        expect(dlg.locator(".rel-status")).to_contain_text("5 releases")
        dlg.get_by_role("button", name="Close").click()
        expect(dlg).to_have_count(0)
        # Movies too
        page.goto(base + "/#/movie/6")
        page.get_by_role("button", name="More actions").click()
        page.get_by_role("menuitem", name="Find releases…").click()
        expect(page.locator("dialog.rel .rel-row")).to_have_count(4, timeout=15000)
        page.keyboard.press("Escape")
        expect(page.locator("dialog.rel")).to_have_count(0)
        page.goto(base + "/#/settings/playback")
        page.get_by_role("button", name="Test this method").click()
        expect(page.locator(".msg.ok").filter(has_text="Converted 4 seconds")).to_be_visible(timeout=60000)
        page.get_by_role("button", name="Save and check").click()
        expect(page.locator(".msg.ok").filter(has_text="Radarr: Found")).to_be_visible()
        expect(page.locator(".msg.ok").filter(has_text="Sonarr: Found")).to_be_visible()
        page.screenshot(path=str(OUT / "31-settings-playback.png"), full_page=True)
        # Link a TV: the TV asks for a code, the admin types it in
        import urllib.request
        req = urllib.request.Request(base + "/api/tv/pair/start", data=b'{"deviceName":"Living Room TV","model":"Roku TV"}', headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        pair = json.loads(urllib.request.urlopen(req).read())
        # Scanning the TV's QR code opens /link?code=… : the TV's name, one Link button
        page.goto(base + "/link?code=" + pair["code"])
        expect(page.locator(".link-tv")).to_contain_text("Living Room TV")
        expect(page.locator(".link-tv")).to_contain_text("(Roku TV)")
        page.get_by_label("Shared TV").check()
        page.get_by_role("button", name="Link", exact=True).click()
        expect(page.get_by_role("heading", name="Linked")).to_be_visible()
        page.goto(base + "/#/tvs")
        expect(page.locator(".li").filter(has_text="Living Room TV")).to_contain_text("Shared")
        # Typing the code in Settings → TVs still works
        req = urllib.request.Request(base + "/api/tv/pair/start", data=b'{"deviceName":"Den TV","model":"Roku Express"}', headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        pair2 = json.loads(urllib.request.urlopen(req).read())
        page.fill("#tv-code", pair2["code"].lower())
        page.get_by_role("button", name="Link TV").click()
        expect(page.locator(".msg.ok")).to_contain_text("Linked")
        expect(page.locator(".li").filter(has_text="Den TV")).to_contain_text("Personal")
        page.screenshot(path=str(OUT / "34-settings-tvs.png"), full_page=True)
        check(not errs, f"admin: no errors {errs}")
        ctx.close()

        # ---------- Casting to a Chromecast (with a pretend Cast library) ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 800}))
        ctx.add_init_script("window.chrome = window.chrome || {}")  # the headless test browser leaves it out; real Chrome has it
        ctx.route("https://www.gstatic.com/cv/js/sender/**", lambda r: r.fulfill(status=200, content_type="text/javascript", body=FAKE_CAST))
        page = ctx.new_page()
        errs = watch(page, "cast")
        sign_in(page, base, "mom", "mom-password-1")
        page.goto(base + "/#/watch/movie/2?from=0")
        cast_btn = page.get_by_role("button", name="Cast to a TV")
        expect(cast_btn).to_be_visible()
        wait_js(page, "(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.5; })()")
        cast_btn.click()
        panel = page.get_by_role("region", name="Casting")
        expect(panel).to_contain_text("Playing on Living Room TV")
        check(page.evaluate("document.querySelector('video').paused"), "the video here pauses when it goes to the TV")
        load = page.evaluate("(() => { const r = window.__cast.loads[0]; return { url: r.media.contentId, type: r.media.contentType, at: r.currentTime, tracks: r.media.tracks.map((t) => t.trackContentId) }; })()")
        check("/api/stream/movie/2?k=c" in load["url"] and load["type"] == "video/mp4", f"the TV gets the MP4 with a key ({load['url']})")
        check(load["at"] > 0.3, f"the TV starts where this screen was ({load['at']})")
        got = page.evaluate("(async (u) => { const r = await fetch(u, { credentials: 'omit', headers: { Range: 'bytes=0-9' } }); return r.status; })", load["url"])
        check(got == 206, f"the TV can fetch it without signing in ({got})")
        sub_status = page.evaluate("(async (u) => (await fetch(u, { credentials: 'omit' })).status)", load["tracks"][0]) if load["tracks"] else 0
        check(sub_status == 200, f"subtitles go along ({len(load['tracks'])} tracks, {sub_status})")
        page.evaluate("window.__cast.tick({ currentTime: 6, duration: 20, playerState: 'PLAYING' })")
        expect(panel.locator(".casttime")).to_contain_text("0:06")
        page.screenshot(path=str(OUT / "46-casting.png"))
        page.get_by_role("button", name="Play or pause on the TV").click()
        check(page.evaluate("window.__cast.players.at(-1).isPaused"), "Pause here pauses the TV")
        page.keyboard.press("ArrowRight")
        check(page.evaluate("window.__cast.players.at(-1).currentTime") == 16, "arrow keys skip on the TV")
        page.get_by_role("button", name="Stop casting").click()
        expect(panel).to_be_hidden()
        wait_js(page, "Math.abs(document.querySelector('video').currentTime - 16) < 1.5")
        check(True, "stopping picks up here where the TV was")

        # An episode that ends on the TV: the next one goes to the TV too
        page.goto(base + "/#/watch/episode/301?from=0")
        expect(cast_btn).to_be_visible()
        cast_btn.click()
        expect(panel).to_contain_text("Playing on Living Room TV")
        dur = page.evaluate("(() => { const v = document.querySelector('video'); return v.duration || 20; })()")
        page.evaluate(f"window.__cast.tick({{ currentTime: {dur} - 1, playerState: 'PLAYING' }})")
        page.evaluate("window.__cast.tick({ playerState: 'IDLE' })")
        expect(page).to_have_url(re.compile(r"#/watch/episode/302"))
        wait_js(page, "window.__cast.loads.length === 3")
        url3 = page.evaluate("window.__cast.loads[2].media.contentId")
        check("/episode/302" in url3, f"the next episode loads on the TV by itself ({url3})")
        check("hls/master.m3u8" in url3 and "k=c" in url3, "an MKV episode goes to the TV converted, as HLS")
        check(not errs, f"cast: no errors {errs}")
        ctx.close()

        # ---------- AirPlay (Safari): the video address carries a key, so an Apple TV can fetch it ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 800}))
        ctx.add_init_script("window.WebKitPlaybackTargetAvailabilityEvent = function () {}; HTMLVideoElement.prototype.webkitShowPlaybackTargetPicker = function () { window.__picker = (window.__picker || 0) + 1; };")
        page = ctx.new_page()
        errs = watch(page, "airplay")
        sign_in(page, base, "mom", "mom-password-1")
        page.goto(base + "/#/watch/movie/2?from=0")
        wait_js(page, "(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.5; })()")
        vsrc = page.evaluate("document.querySelector('video').src")
        check("k=c" in vsrc, f"Safari's video address has a cast key ({vsrc})")
        air = page.get_by_role("button", name="AirPlay")
        check(air.is_hidden(), "no AirPlay button until an Apple TV is around")
        page.evaluate("(() => { const e = new Event('webkitplaybacktargetavailabilitychanged'); e.availability = 'available'; document.querySelector('video').dispatchEvent(e); })()")
        expect(air).to_be_visible()
        air.click()
        check(page.evaluate("window.__picker") == 1, "AirPlay opens the system's device picker")
        check(not errs, f"airplay: no errors {errs}")
        ctx.close()

        # ---------- Play on a Roku: pick a TV from the player ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 800}))
        ctx.route("**/api/cast/tvs", lambda r: r.fulfill(status=200, content_type="application/json", body='{"tvs":[{"id":9,"name":"Den TV","model":"Roku Ultra","shared":false}]}'))
        sent = []
        ctx.route("**/api/cast/tvs/9/play", lambda r: (sent.append(r.request.post_data), r.fulfill(status=200, content_type="application/json", body='{"ok":true,"name":"Den TV"}')))
        page = ctx.new_page()
        errs = watch(page, "roku")
        sign_in(page, base, "mom", "mom-password-1")
        page.goto(base + "/#/watch/movie/2?from=0")
        wait_js(page, "(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.5; })()")
        page.get_by_role("button", name="Play on a TV").click()
        page.get_by_role("menuitem", name="Den TV").click()
        expect(page.locator(".toast").filter(has_text="Playing on Den TV")).to_be_visible()
        check(sent and '"kind":"movie"' in sent[0] and '"id":2' in sent[0], f"the movie goes to the Roku ({sent})")
        check(page.evaluate("document.querySelector('video').paused"), "and stops playing here")
        check(not errs, f"roku: no errors {errs}")
        ctx.close()


        # ---------- Music (Navidrome) ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "music")
        sign_in(page, base, "mom", "mom-password-1")
        page.get_by_role("link", name="Music", exact=True).first.click()
        recent = page.get_by_role("region", name="Recently added")
        expect(recent.locator(".pcard").first).to_contain_text("In Rainbows")
        page.screenshot(path=str(OUT / "48-music-home.png"), full_page=True)
        page.goto(base + "/#/music/album/al-2")
        expect(page.locator(".mhero h1")).to_have_text("OK Computer")
        expect(page.locator(".song")).to_have_count(3)
        page.get_by_role("button", name="▶ Play").click()
        bar = page.get_by_role("region", name="Music player")
        expect(bar).to_contain_text("OK Computer song 1")
        wait_js(page, "(() => { const s = document.querySelector('.song.on'); return s && s.dataset.song === 'so-al-2-1'; })()")
        page.screenshot(path=str(OUT / "48-music-album.png"), full_page=True)
        bar.get_by_role("button", name="Next song").click()
        expect(bar).to_contain_text("OK Computer song 2")
        page.locator(".song").nth(2).click()
        expect(bar).to_contain_text("OK Computer song 3")
        expect(bar).to_contain_text("3 of 3")
        # Moving around keeps it playing; a video stops it
        page.goto(base + "/#/music/artists")
        expect(page.locator(".pcard")).to_have_count(2)
        expect(bar).to_be_visible()
        page.locator(".pcard").filter(has_text="Radiohead").click()
        expect(page.locator(".mhero h1")).to_have_text("Radiohead")
        page.get_by_role("button", name="⤮ Shuffle").click()
        expect(bar).to_contain_text("1 of 6")
        page.goto(base + "/#/music")
        page.get_by_label("Search music").fill("punisher")
        expect(page.get_by_role("region", name="Albums").locator(".pcard")).to_contain_text("Punisher")
        check(not errs, f"music: no errors {errs}")
        ctx.close()

        # ---------- Search everything (one box, like Plex) ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "search")
        sign_in(page, base, "mom", "mom-password-1")
        page.keyboard.press("/")
        expect(page.get_by_role("searchbox", name="Search everything")).to_be_focused()
        check(page.url.endswith("#/search"), "/ opens Search")
        page.get_by_role("searchbox", name="Search everything").fill("radiohead")
        expect(page.get_by_role("region", name="Artists").locator(".pcard")).to_contain_text("Radiohead")
        expect(page.get_by_role("region", name="Albums").locator(".pcard")).to_have_count(2)
        page.get_by_role("searchbox", name="Search everything").fill("paddington")
        expect(page.get_by_role("region", name=re.compile("^Movies and shows")).locator(".pcard").first).to_contain_text("Paddington")
        expect(page.locator(".search-out .muted").filter(has_text="Searching")).to_be_hidden()
        page.screenshot(path=str(OUT / "71-search-everything.png"), full_page=True)
        check("q=paddington" in page.url, "the words stay in the address")
        page.get_by_role("region", name=re.compile("^Movies and shows")).locator(".pcard").first.click()
        expect(page.locator("h1").first).to_contain_text("Paddington")
        page.go_back()
        expect(page.get_by_role("searchbox", name="Search everything")).to_have_value("paddington")
        expect(page.get_by_role("region", name=re.compile("^Movies and shows")).locator(".pcard").first).to_contain_text("Paddington")
        page.get_by_role("searchbox", name="Search everything").fill("dune")
        add = page.get_by_role("region", name="Add to your Watchlist")
        expect(add.locator(".res").first).to_contain_text("Dune")
        page.get_by_role("searchbox", name="Search everything").fill("zzzqqq")
        expect(page.get_by_text("Nothing matches “zzzqqq”.")).to_be_visible()
        check(not errs, f"search: no errors {errs}")
        ctx.close()

        # ---------- Mark watched / unwatched (episode tick, season, whole show) ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "watched")
        sign_in(page, base, "jake", "jake-password-1")
        page.goto(base + "/#/show/10/season/4")
        tick = page.get_by_role("button", name="Mark watched: episode 2")
        tick.click()
        expect(page.get_by_role("button", name="Mark unwatched: episode 2")).to_be_visible()
        expect(page.locator('.erow[data-ep="2"] .chip.ok')).to_have_text("Watched")
        page.screenshot(path=str(OUT / "72-episode-watched.png"), full_page=True)
        page.get_by_role("button", name="Mark season watched").click()
        expect(page.locator(".toast").filter(has_text="episodes watched")).to_be_visible()
        expect(page.locator(".erow.done")).to_have_count(page.locator(".erow").count())
        expect(page.get_by_role("button", name="Mark unwatched", exact=True)).to_be_visible()
        page.goto(base + "/#/show/10")
        page.get_by_role("button", name="Mark unwatched").click()
        expect(page.get_by_role("button", name="Mark watched")).to_be_visible()
        page.goto(base + "/#/show/10/season/4")
        expect(page.locator(".erow.done")).to_have_count(0)
        check(not errs, f"watched: no errors {errs}")
        ctx.close()

        # ---------- Photos (folders on disk) ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "photos")
        sign_in(page, base, "mom", "mom-password-1")
        page.get_by_role("link", name="Photos", exact=True).first.click()
        expect(page.locator(".phmonth").first).to_have_text("May 2026")
        expect(page.locator(".title-row .lbl")).to_contain_text("38 photos · 1 video")
        wait_js(page, "[...document.querySelectorAll('.ph img')].slice(0, 12).every((i) => i.complete && i.naturalWidth > 0)")
        page.screenshot(path=str(OUT / "49-photos-timeline.png"))
        page.locator(".ph").first.click()
        view = page.get_by_role("dialog", name="Photo viewer")
        expect(view).to_be_visible()
        wait_js(page, "(() => { const i = document.querySelector('.phstage img'); return i && i.complete && i.naturalWidth > 0; })()")
        first = page.locator(".phtitle b").inner_text()
        page.keyboard.press("ArrowRight")
        expect(page.locator(".phtitle b")).not_to_have_text(first)
        page.keyboard.press("i")
        expect(page.locator(".phinfo")).to_contain_text("Camera")
        wait_js(page, "(() => { const i = document.querySelector('.phstage img'); return i && i.complete && i.naturalWidth > 0; })()")
        page.screenshot(path=str(OUT / "49-photos-viewer.png"))
        page.keyboard.press("Escape")
        expect(view).to_have_count(0)
        check(page.url.endswith("#/photos"), f"closing the viewer stays on the page ({page.url})")
        # The browser's Back button closes the viewer too
        page.locator(".ph").nth(2).click()
        expect(view).to_be_visible()
        page.go_back()
        expect(view).to_have_count(0)
        check("#/photos" in page.url, "Back closed the viewer, not the page")
        # Jump to a month
        page.get_by_label("Jump to a month").select_option("2025-08")
        expect(page.locator(".phmonth").first).to_have_text("August 2025")
        # Albums: folders with folders inside
        page.get_by_role("link", name="Albums", exact=True).click()
        expect(page.locator(".phalb").filter(has_text="Trips")).to_contain_text("16 items")
        page.screenshot(path=str(OUT / "49-photos-albums.png"))
        page.locator(".phalb").filter(has_text="Birthdays").click()
        page.locator(".phalb").filter(has_text="Ava 7").click()
        expect(page.locator(".title-row h1")).to_have_text("Ava 7")
        expect(page.locator(".ph")).to_have_count(9)
        expect(page.locator(".ph.vid .phdur")).to_have_text("▶ 0:04")
        expect(page.locator(".crumbs")).to_contain_text("Birthdays")
        page.get_by_role("button", name="▶ Slideshow").click()
        expect(view).to_have_class(re.compile("playing"))
        name1 = page.locator(".phtitle b").inner_text()
        page.wait_for_timeout(5600)
        check(page.locator(".phtitle b").inner_text() != name1, "the slideshow moves on by itself")
        page.keyboard.press(" ")
        expect(view).not_to_have_class(re.compile("playing"))
        page.keyboard.press("Escape")
        # The video plays in the viewer
        page.locator(".ph.vid").click()
        wait_js(page, "(() => { const v = document.querySelector('.phstage video'); return v && v.readyState >= 2; })()")
        page.keyboard.press("Escape")
        check(not errs, f"photos: no errors {errs}")
        # On a phone
        ph = ctx.new_page()
        ph.set_viewport_size({"width": 390, "height": 844})
        ph.goto(base + "/#/photos")
        expect(ph.locator(".ph").first).to_be_visible()
        wait_js(ph, "[...document.querySelectorAll('.ph img')].slice(0, 12).every((i) => i.complete && i.naturalWidth > 0)")
        check(ph.evaluate("document.documentElement.scrollWidth <= 390"), "phone: no sideways scroll")
        ph.screenshot(path=str(OUT / "49-photos-phone.png"))
        ctx.close()
        # The admin's settings page
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        sign_in(page, base, "tanner", "correct-horse-battery")
        page.goto(base + "/#/settings/photos")
        expect(page.get_by_label("Album name")).to_have_value("Family photos")
        expect(page.locator(".phset .hint")).to_contain_text("39 photos and videos found")
        page.screenshot(path=str(OUT / "49-photos-settings.png"))
        ctx.close()

        # ---------- Downloads for offline ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 800}))
        page = ctx.new_page()
        errs = watch(page, "offline")
        sign_in(page, base, "mom", "mom-password-1")
        wait_js(page, "!!navigator.serviceWorker && navigator.serviceWorker.getRegistration().then((r) => !!r)")
        page.goto(base + "/#/movie/2")
        page.get_by_role("button", name="Download").click()
        dlg = page.get_by_role("dialog", name="Download for offline")
        expect(dlg).to_contain_text("Good (720p)")
        dlg.get_by_text("Small (480p)").click()
        dlg.get_by_role("button", name="Download").click()
        expect(page.locator(".toast").filter(has_text="ready to watch offline")).to_be_visible(timeout=30000)
        expect(page.locator(".dbtns [data-offline]")).to_have_attribute("aria-label", "Downloaded")
        # An MKV episode is converted for the phone first
        page.goto(base + "/#/show/10/season/4")
        page.get_by_role("button", name="Download episode 2").click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        expect(page.locator(".toast").filter(has_text="S4 · E2 is ready to watch offline")).to_be_visible(timeout=60000)
        # The Offline page shows the speed and the time left, converting and saving
        turns = {"n": 0}
        def slow(route):
            turns["n"] += 1
            if turns["n"] < 4:
                route.fulfill(json={"state": "converting", "pct": 34, "speed": 2.4, "left": 720, "duration": 2400})
            else:
                route.fulfill(json={"state": "ready", "size": 90000000, "piece": 16777216, "v": "x", "duration": 2400})
        page.route(re.compile(r"/api/offline/movie/6(\?.*)?$"), slow)
        # Slow enough to watch: the file arrives in small pieces, and Stop stays the same button meanwhile
        page.evaluate("""() => { const real = window.fetch; window.fetch = async (u, o) => {
            if (!String(u).includes('/api/offline/movie/6/file')) return real(u, o);
            let n = 0;
            return new Response(new ReadableStream({ async pull(c) { if (n++ >= 60) return c.close(); await new Promise((r) => setTimeout(r, 100)); c.enqueue(new Uint8Array(300000)); } }), { headers: { 'Content-Length': '90000000' } });
        }; }""")
        page.evaluate("location.hash = '#/movie/6'")
        page.get_by_role("button", name="Download", exact=True).click()
        page.get_by_role("dialog", name="Download for offline").get_by_role("button", name="Download").click()
        expect(page.locator(".dbtns [data-offline]")).to_have_attribute("aria-label", "Converting 34%")
        page.evaluate("location.hash = '#/offline'")
        expect(page.locator(".offjob")).to_contain_text("2.4× speed · 12 min left")
        page.screenshot(path=str(OUT / "47-offline-converting.png"), full_page=True)
        expect(page.locator(".offjob .offmore")).to_have_text(re.compile(r"^\d+(\.\d)? [KM]B/s · \d+ [KM]B of 86 MB · .+ left$"), timeout=20000)
        page.evaluate("window.stopBtn = document.querySelector('.offjob button')")
        page.wait_for_timeout(2500)
        check(page.evaluate("window.stopBtn.isConnected"), "Stop isn't redrawn while the numbers change")
        page.screenshot(path=str(OUT / "47-offline-saving.png"), full_page=True)
        page.unroute(re.compile(r"/api/offline/movie/6(\?.*)?$"))
        page.get_by_role("button", name="Stop", exact=True).click()
        page.reload()
        expect(page.locator(".offrow")).to_have_count(2)
        page.screenshot(path=str(OUT / "47-offline-list.png"), full_page=True)
        check(page.get_by_role("link", name="Offline", exact=True).count() >= 1, "Offline shows in the menu once something is downloaded")

        # No connection: the page still opens, and the downloads play
        ctx.set_offline(True)
        page.reload()
        expect(page.locator(".offbanner")).to_contain_text("You're offline")
        expect(page.locator(".offrow")).to_have_count(2)
        page.screenshot(path=str(OUT / "47-offline-no-connection.png"), full_page=True)
        page.locator(".offrow").filter(has_text="Paddington").get_by_role("link").click()
        wait_js(page, "(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; })()", 20000)
        check(page.evaluate("document.querySelectorAll('video track').length") >= 1, "subtitles came along")
        page.evaluate("document.querySelector('video').currentTime = 6")
        page.wait_for_timeout(500)
        page.evaluate("document.querySelector('video').pause()")
        page.wait_for_timeout(300)
        check(page.evaluate("Object.entries(JSON.parse(localStorage.getItem('sb.offlinePos'))).find(([k, v]) => k.endsWith('/movie:2') && !v.sent)[1].pos") >= 5, "the place is kept while offline")
        page.go_back()
        page.locator(".offrow").filter(has_text="The Bear").get_by_role("link").click()
        wait_js(page, "(() => { const v = document.querySelector('video'); return v && v.currentTime > 1; })()", 20000)
        check(True, "the converted episode plays with no connection")

        # Back online: the place goes to the server
        ctx.set_offline(False)
        page.goto(base + "/#/offline")
        page.reload()
        wait_js(page, "((q) => q.length > 0 && q.every((v) => v.sent))(Object.values(JSON.parse(localStorage.getItem('sb.offlinePos') || '{}')))", 15000)
        check(True, "places from offline go to the server once it's back")
        page.locator(".offrow").filter(has_text="Paddington").get_by_role("button", name=re.compile("Delete")).click()
        expect(page.locator(".offrow")).to_have_count(1)
        check(not errs or all("Failed to load resource" in e or "ERR_INTERNET_DISCONNECTED" in e for e in errs), f"offline: no errors {errs}")
        ctx.close()
        b.close()
finally:
    proc.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
