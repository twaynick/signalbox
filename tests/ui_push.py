"""Browser check for notifications: turning them on, choosing, the notification itself and tapping it, iPhone steps, signing out.

The browser's own push service can't be reached from a test, so getting an address is pretended;
showing and tapping a notification is the real service worker.

Run:  python3 tests/ui_push.py [out-dir]
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


# A device with real keys, at Google's address (nothing is sent there: the tests never press "Send a test" for real)
FAKE = """(() => {
  let sub = null;
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  PushManager.prototype.getSubscription = async () => sub;
  PushManager.prototype.subscribe = async (o) => {
    const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const raw = b64(await crypto.subtle.exportKey('raw', k.publicKey));
    const json = { endpoint: 'https://fcm.googleapis.com/fcm/send/test-' + Math.random(), keys: { p256dh: raw, auth: b64(crypto.getRandomValues(new Uint8Array(16))) } };
    sub = { options: { applicationServerKey: o.applicationServerKey.buffer }, toJSON: () => json, unsubscribe: async () => { sub = null; window.gone = true; return true; } };
    return sub;
  };
  let perm = 'default';
  Object.defineProperty(Notification, 'permission', { get: () => sessionStorage.perm || perm });
  Notification.requestPermission = async () => { sessionStorage.perm = 'granted'; return 'granted'; };
})()"""


def sign_in(page, base, user, pw):
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()
    expect(page.locator("header .me")).to_be_visible()


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chromium")
        ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2, permissions=["notifications"])
        ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
        ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
        ctx.add_init_script(FAKE)
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
        sign_in(page, base, "tanner", "correct-horse-battery")
        page.goto(f"{base}/#/account")
        card = page.locator("#my-push")
        expect(card.get_by_role("button", name="Turn on for this device")).to_be_visible()
        check(card.locator("input[type=checkbox]").count() == 0, "nothing to choose before it's on")
        card.scroll_into_view_if_needed()
        card.screenshot(path=str(OUT / "push-off.png"))
        card.get_by_role("button", name="Turn on for this device").click()
        expect(card.get_by_role("button", name="Send a test")).to_be_visible()
        expect(card.locator(".switch")).to_have_count(7)
        check(card.locator("input:checked").count() == 7, "an admin gets ready, episodes, watch together, offline downloads, shared zips, requests and server problems")
        card.locator(".switch", has_text="New episodes").locator("input").uncheck()
        page.wait_for_timeout(300)
        card.screenshot(path=str(OUT / "push-on.png"))
        page.reload()
        expect(card.get_by_role("button", name="Turn off here")).to_be_visible()
        check(not card.locator(".switch", has_text="New episodes").locator("input").is_checked(), "a choice is remembered")
        check(page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "nothing sticks out on a phone")

        # The notification itself, from the real service worker
        cdp = ctx.new_cdp_session(page)
        regs = []
        cdp.on("ServiceWorker.workerRegistrationUpdated", lambda e: regs.extend(e["registrations"]))
        cdp.send("ServiceWorker.enable")
        page.wait_for_function("navigator.serviceWorker.controller")
        page.wait_for_timeout(300)

        def push(data):
            cdp.send("ServiceWorker.deliverPushMessage", {"origin": base, "registrationId": regs[0]["registrationId"], "data": data})
            page.wait_for_timeout(500)
            return page.evaluate("navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.map((n) => [n.title, n.body, n.tag, n.data && n.data.url]))")

        url = f"{base}/#/movie/2"
        msg = lambda t: json.dumps({"web_push": 8030, "notification": {"title": t, "body": "Downloaded and ready to watch.", "navigate": url, "tag": "movie:1"}})
        shown = push(msg("Dune is ready"))
        check(shown == [["Dune is ready", "Downloaded and ready to watch.", "movie:1", url]], f"it shows what the server sent {shown}")
        check([x[0] for x in push(msg("Dune is ready again"))] == ["Dune is ready again"], "a newer one takes the older one's place")
        check(["SignalBox"] == [x[0] for x in push("not json") if x[0] == "SignalBox"], "something odd still shows a plain notification")

        # Tapping it moves the open window to its page
        sw = ctx.service_workers[0]
        tap = "(url) => { const e = new Event('notificationclick'); let done; e.waitUntil = (p) => { done = p; }; Object.defineProperty(e, 'notification', { value: { close() {}, data: { url } } }); self.dispatchEvent(e); return Promise.race([Promise.resolve(done).then(() => 'ok', (x) => String(x)), new Promise((r) => setTimeout(() => r('slow'), 3000))]); }"
        print("     tap:", sw.evaluate(tap, url))
        page.wait_for_timeout(600)
        check(page.url == url, f"tapping it opens the movie ({page.url})")
        sw.evaluate(tap, "https://evil.example/")
        page.wait_for_timeout(600)
        check(page.url.startswith(base), "it never leaves SignalBox")

        page.goto(f"{base}/#/account")
        expect(card.get_by_role("button", name="Turn off here")).to_be_visible()
        page.get_by_role("button", name="Sign out").click()
        page.locator("#user").wait_for()
        check(page.evaluate("window.gone === true && !localStorage.getItem('sb.push')"), "signing out turns it off on this device")
        check(not errs, f"no errors on the page {errs[:3]}")
        ctx.close()

        # An iPhone in Safari: steps, not a button that can't work
        ip = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2, user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1")
        ip.route("https://image.tmdb.org/**", lambda r: r.abort())
        ip.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}; delete window.PushManager;")
        page = ip.new_page()
        sign_in(page, base, "mom", "mom-password-1")
        page.goto(f"{base}/#/account")
        card = page.locator("#my-push")
        expect(card).to_contain_text("Add to Home Screen")
        check(card.get_by_role("button").count() == 0, "an iPhone in Safari gets the steps")
        card.scroll_into_view_if_needed()
        card.screenshot(path=str(OUT / "push-iphone.png"))
        ip.close()
        b.close()
finally:
    dev.terminate()
print(f"{len(failures)} failures")
sys.exit(1 if failures else 0)
