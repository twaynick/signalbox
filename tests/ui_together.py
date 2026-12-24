"""Browser check for watching together: two people in two browsers, and how far apart their videos really are.

Run:  python3 tests/ui_together.py [out-dir] [part ...]   (parts: ask converted next tap tv lg; all of them if none is named)
"""
import json
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

sys.argv, ARGS = sys.argv[:1], sys.argv[1:]
ROOT = Path(__file__).resolve().parent.parent
OUT = Path(ARGS[0] if ARGS else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
PARTS = ARGS[1:] or ["ask", "converted", "next", "tap", "tv", "lg"]
failures = []
GREY = b'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="#343c4a"/></svg>'


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what, flush=True)
    if not cond:
        failures.append(what)


def person(b, base, user, pw, **ctx_args):
    ctx = b.new_context(**ctx_args)
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/svg+xml", body=GREY))
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    page = ctx.new_page()
    page.errs = []
    page.on("pageerror", lambda e: page.errs.append(f"{user}: {e}"))
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_role("link", name="Library", exact=True)).to_be_visible()
    return page


# What's on screen: the player's own clock, with the moment it was read
AT = "() => { const v = document.querySelector('.watch video'); if (!v) return { t: 0, paused: true, wall: Date.now(), rate: 1, ready: -1 }; return { t: v.currentTime, paused: v.paused, wall: Date.now(), rate: v.playbackRate, ready: v.readyState }; }"


def apart(a, b, shift=0.0):
    x, y = a.evaluate(AT), b.evaluate(AT)
    return (x["t"] - y["t"]) - (x["wall"] - y["wall"]) / 1000 * (0 if x["paused"] else 1) + shift


def until(fn, what, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        if fn():
            check(True, what)
            return True
        A.wait_for_timeout(100)
    check(False, what)
    return False


def room(what):
    return A.evaluate("async () => (await (await fetch('/api/together', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify(" + what + ") })).json()).code")


proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
base = json.loads(proc.stdout.readline())["base"]
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        A = person(br, base, "tanner", "correct-horse-battery", viewport={"width": 1280, "height": 800})
        B = person(br, base, "mom", "mom-password-1", viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)

        # ---------- Asking someone ----------
        if "ask" in PARTS:
            A.goto(base + "/#/movie/2")
            A.get_by_role("button", name="Watch together").click()
            dlg = A.get_by_role("dialog")
            dlg.get_by_role("button", name="Mom").click()
            A.wait_for_timeout(300)
            A.screenshot(path=str(OUT / "together-ask.png"))
            dlg.get_by_role("button", name="Next").click()
            expect(A.locator(".tgpanel")).to_be_visible()
            expect(A.locator(".tgpanel")).to_contain_text("Tanner (you)")
            code = A.locator(".tgcode b").inner_text()
            check(A.evaluate(AT)["paused"], "it waits for someone to press play")
            B.goto(base + "/#/library")
            strip = B.locator(".tgstrip a")
            expect(strip).to_contain_text("Tanner wants to watch with you", timeout=20000)
            B.wait_for_timeout(500)
            B.screenshot(path=str(OUT / "together-invite-phone.png"))
            strip.click()
            expect(B.get_by_role("heading", name="Paddington in Peru")).to_be_visible()
            B.screenshot(path=str(OUT / "together-join-phone.png"))
            B.get_by_role("link", name="Join", exact=True).click()
            expect(A.locator(".tgpanel")).to_contain_text("Mom")
            until(lambda: B.evaluate(AT)["ready"] >= 3, "Mom's video is loaded")
            A.wait_for_timeout(600)
            A.screenshot(path=str(OUT / "together-panel.png"))

            # ---------- In step ----------
            A.locator(".tgpanel").get_by_role("button", name="Start").click()
            until(lambda: not A.evaluate(AT)["paused"] and not B.evaluate(AT)["paused"], "it starts for both")
            A.wait_for_timeout(2500)
            d = apart(A, B)
            check(abs(d) < 0.15, f"they're in step after starting ({d * 1000:.0f} ms apart)")
            B.evaluate("() => { document.querySelector('.watch video').currentTime += 0.9; }")
            A.wait_for_timeout(600)
            check(B.evaluate(AT)["rate"] < 1, "a phone that's ahead slows down a touch")
            A.wait_for_timeout(500)
            A.keyboard.press("k")
            until(lambda: B.evaluate(AT)["paused"], "a pause reaches the other one", 2)
            A.wait_for_timeout(1500)
            check(abs(apart(A, B)) < 0.35, f"both stopped at the same place ({apart(A, B) * 1000:.0f} ms apart)")
            expect(B.locator(".tgwait")).to_contain_text("Tanner paused")
            B.locator(".watch .vbtn.main").click()
            until(lambda: not A.evaluate(AT)["paused"], "play from the phone starts both", 4)
            A.keyboard.press("ArrowRight")
            A.wait_for_timeout(2500)
            check(not A.evaluate(AT)["paused"] and not B.evaluate(AT)["paused"] and abs(apart(A, B)) < 0.15, f"skipping takes both there ({apart(A, B) * 1000:.0f} ms apart)")
            B.wait_for_timeout(300)
            B.screenshot(path=str(OUT / "together-playing-phone.png"))
            # A pause that didn't come from our buttons (headphones, the lock screen) counts too
            B.evaluate("() => document.querySelector('.watch video').pause()")
            until(lambda: A.evaluate(AT)["paused"], "pausing with the headphone button pauses both", 3)

            # ---------- Leaving ----------
            B.goto(base + "/#/library")
            expect(A.locator(".tgwait")).to_contain_text("Mom left")
            A.locator(".watch .vbtn.main").click()
            until(lambda: not A.evaluate(AT)["paused"], "the one who stayed can carry on")
            A.goto(base + "/#/library")

        # ---------- A file whose sound has to be converted: the stream starts on a keyframe, not where it was asked to ----------
        if "converted" in PARTS:
            A.goto(base + "/#/watch/movie/6?from=7")
            until(lambda: A.evaluate(AT)["ready"] >= 3 and not A.evaluate(AT)["paused"], "a converted film starts at 7 s")
            until(lambda: A.evaluate(AT)["t"] > 7, "at the place itself, not the keyframe before it", 10)
            A.wait_for_timeout(400)
            x = A.evaluate("() => { const v = document.querySelector('.watch video'); return { t: v.currentTime, src: v.src, label: document.querySelector('.vtime').textContent }; }")
            check(x["t"] >= 6.9 and "start=0.0" in x["src"] and x["label"].startswith(("0:07", "0:08")), f"it says where it really is: {x}")
            A.goto(base + "/#/library")
            r = room("{ kind: 'movie', id: 6, pos: 12 }")
            A.goto(base + f"/#/watch/movie/6?together={r}")
            B.goto(base + f"/#/watch/movie/6?together={r}")
            until(lambda: A.evaluate(AT)["ready"] >= 3 and B.evaluate(AT)["ready"] >= 3, "both have loaded a converted one")
            A.wait_for_timeout(1500)
            check(abs(A.evaluate(AT)["t"] - (12 - 10.417)) < 0.4, f"at 12 s, 1.6 s into a stream that starts at 10.4 ({A.evaluate(AT)['t']:.2f})")
            A.keyboard.press("k")
            until(lambda: not A.evaluate(AT)["paused"] and not B.evaluate(AT)["paused"], "it starts for both")
            A.wait_for_timeout(1500)
            check(abs(apart(A, B)) < 0.2, f"in step ({apart(A, B) * 1000:.0f} ms apart)")
            A.goto(base + "/#/library")
            B.goto(base + "/#/library")

        # ---------- The next episode ----------
        if "next" in PARTS:
            r = room("{ kind: 'episode', id: 401 }")
            A.goto(base + f"/#/watch/episode/401?together={r}")
            B.goto(base + f"/#/watch/episode/401?together={r}")
            until(lambda: A.locator(".tgfaces .avatar").count() == 2, "both are in")
            A.get_by_role("link", name="Next episode").click()
            until(lambda: "episode/402" in A.url and "episode/402" in B.url, "the next episode opens for both")
            until(lambda: not A.evaluate(AT)["paused"] and not B.evaluate(AT)["paused"], "and starts by itself")
            check(A.locator(".tgfaces .avatar").count() == 2, "still in the same room")

        # ---------- A browser that won't start sound by itself ----------
        if "tap" in PARTS:
            C = person(br, base, "jake", "jake-password-1", viewport={"width": 1280, "height": 800})
            r = room("{ kind: 'movie', id: 2 }")
            A.goto(base + f"/#/watch/movie/2?together={r}")
            until(lambda: A.evaluate(AT)["ready"] >= 3, "a fresh room")
            A.keyboard.press("k")
            until(lambda: not A.evaluate(AT)["paused"], "one person can start alone")
            C = C.context.new_page()  # one Jake hasn't touched yet. This test browser starts sound anyway, so it's told not to, as iPhones do
            C.add_init_script("let touched = false; addEventListener('pointerup', () => { touched = true; }, true); const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { return this.muted || touched ? play.call(this) : Promise.reject(new DOMException('Not yet', 'NotAllowedError')); };")
            C.goto(base + f"/#/watch/movie/2?together={r}")
            expect(C.get_by_role("button", name="Tap to join in")).to_be_visible(timeout=20000)
            check(not A.evaluate(AT)["paused"], "nobody else has to stop for a latecomer")
            C.get_by_role("button", name="Tap to join in").click()
            until(lambda: not C.evaluate(AT)["paused"], "a tap gets them going")
            C.wait_for_timeout(3000)
            check(abs(apart(A, C)) < 0.3, f"and in step ({apart(A, C) * 1000:.0f} ms apart)")
        # ---------- On a TV ----------
        for which in ("tv", "lg"):
            if which not in PARTS:
                continue
            ua = {"user_agent": "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36"} if which == "lg" else {}
            ctx = br.new_context(viewport={"width": 1280, "height": 720}, **ua)
            ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/svg+xml", body=GREY))
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            T = ctx.new_page()
            T.errs = []
            T.on("pageerror", lambda e, T=T: T.errs.append(str(e)))
            T.goto(base + "/tv/" + ("?oldtv=1" if which == "lg" else ""))

            def k(key, n=1):
                for _ in range(n):
                    T.keyboard.press(key)
                    T.wait_for_timeout(200)

            VT = AT.replace(".watch video", ".player video")
            T.locator(".code").wait_for()
            T.wait_for_timeout(800)
            k("Enter")
            T.locator("#tv-user").wait_for()
            T.keyboard.type("mom")
            k("Enter")
            T.keyboard.type("mom-password-1")
            k("Enter")
            T.locator(".welcome .pic-pick.on, .rail").first.wait_for()
            if T.locator(".welcome").count():  # only the first time
                for step in (".welcome .pic-pick.on", ".welcome .swatch.on", ".welcome .choice.on"):
                    T.locator(step).first.wait_for()
                    k("Enter")
            T.locator(".rail").wait_for()
            me = {"mom": A.evaluate("async () => (await (await fetch('/api/together')).json()).friends.find((f) => f.name === 'Mom').id")}
            r = room("{ kind: 'movie', id: 2, invite: [%d] }" % me["mom"])
            A.goto(base + f"/#/watch/movie/2?together={r}")
            expect(A.locator(".tgpanel")).to_contain_text("Tanner (you)")
            T.reload()
            T.locator(".card.on").wait_for()
            expect(T.locator(".row h2").first).to_have_text("Watch together")
            expect(T.locator(".card.on .d")).to_have_text("With Tanner")
            T.wait_for_timeout(600)
            T.screenshot(path=str(OUT / f"together-{which}-home.png"))
            k("Enter")
            expect(T.locator(".tgcard")).to_contain_text("Tanner")
            until(lambda: T.evaluate(VT)["ready"] >= 3 and A.evaluate(AT)["ready"] >= 3, "the TV has loaded it")
            T.wait_for_timeout(500)
            T.screenshot(path=str(OUT / f"together-{which}-waiting.png"))
            k("Enter")
            until(lambda: not A.evaluate(AT)["paused"] and not T.evaluate(VT)["paused"], "OK on the remote starts both")

            def gap():
                x, y = A.evaluate(AT), T.evaluate(VT)
                return (x["t"] - y["t"]) - (0 if x["paused"] else (x["wall"] - y["wall"]) / 1000)
            A.wait_for_timeout(3000)
            check(abs(gap()) < (0.45 if which == "lg" else 0.15), f"in step ({gap() * 1000:.0f} ms apart)")
            if which == "lg":  # this one can't bend, so it pauses when it's ahead
                T.evaluate("() => { document.querySelector('.player video').currentTime += 1.5; }")
                until(lambda: T.evaluate(VT)["paused"], "a TV that's ahead stands still for a moment", 5)
                until(lambda: not T.evaluate(VT)["paused"], "and goes on by itself", 5)
                A.wait_for_timeout(700)
                check(abs(gap()) < 0.45 and T.evaluate(VT)["rate"] == 1, f"in step again ({gap() * 1000:.0f} ms apart)")
            T.screenshot(path=str(OUT / f"together-{which}-playing.png"))
            k("Enter")
            until(lambda: A.evaluate(AT)["paused"], "OK pauses both", 3)
            k("ArrowLeft")
            until(lambda: "skipped to" in (A.locator(".tgwait").text_content() or ""), "left takes both back", 4)
            k("ArrowDown")
            T.locator(".dialog").wait_for()
            check("Jake" not in T.locator(".dialog").inner_text(), "Mom isn't told who else has an account")
            k("Escape")
            T.wait_for_timeout(300)
            k("Escape")
            expect(A.locator(".tgwait")).to_contain_text("Mom left")
            # Starting one from the TV
            T.goto(base + "/tv/")
            T.locator(".card.on").wait_for()
            T.locator(".row", has_text="Recently added movies").locator(".card", has_text="Paddington in Peru").click()
            T.locator('[data-key="together"]').click()
            expect(T.locator(".dialog")).to_contain_text("Tanner")
            k("Enter")
            T.wait_for_timeout(500)
            if T.locator(".dialog").count():
                k("Enter")
            expect(T.locator(".tgcard")).to_contain_text("Asked")
            T.wait_for_timeout(500)
            T.screenshot(path=str(OUT / f"together-{which}-asked.png"))
            check(not T.errs, f"no page errors {T.errs}")
            A.goto(base + "/#/library")
            ctx.close()
        for p in (A, B):
            check(not p.errs, f"no page errors {p.errs}")
        br.close()
finally:
    proc.terminate()
print("\n%d failures" % len(failures))
for f in failures:
    print(" -", f)
sys.exit(1 if failures else 0)
