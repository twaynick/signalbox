"""Browser check for the LG / Samsung TV app's start page (tvapps/shell), pretending to be an LG TV.

It finds a fake server on the network, connects to the real dev server by address, shows the TV page in its frame,
and handles the TV page's Change server and Leave requests.

Run:  python3 tests/ui_tvapps.py [out-dir]
"""
import json
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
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


def wait_js(target, expr, timeout=15000):
    waited = 0
    while waited < timeout:
        if target.evaluate(expr):
            return True
        target.wait_for_timeout(200) if hasattr(target, "wait_for_timeout") else target.page.wait_for_timeout(200)
        waited += 200
    raise AssertionError(f"timed out waiting for: {expr}")


class Stub(BaseHTTPRequestHandler):
    """Another SignalBox on the 'network' (127.0.0.5:1111), so the network search has something to find"""
    def do_GET(self):
        body = json.dumps({"ok": True, "app": "signalbox", "version": "9.9.9"}).encode() if self.path == "/healthz" else b"{}"
        self.send_response(200 if self.path == "/healthz" else 404)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


# An LG TV, as far as the page can tell: the Luna bridge answers with an address on 127.0.0.x
FAKE_LG = """
window.__exited = false;
window.PalmSystem = { platformBack: function () { window.__exited = true; } };
window.PalmServiceBridge = function () {
  var self = this;
  this.call = function (uri) {
    var r = uri.indexOf('connectionmanager') > 0 ? { returnValue: true, wired: { state: 'connected', ipAddress: '127.0.0.9' } }
      : { returnValue: true, modelName: 'OLED65C3' };
    setTimeout(function () { self.onservicecallback(JSON.stringify(r)); }, 20);
  };
};
"""

stub = ThreadingHTTPServer(("127.0.0.5", 1111), Stub)
threading.Thread(target=stub.serve_forever, daemon=True).start()
proc = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
info = json.loads(proc.stdout.readline())
base = info["base"]
errs = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context(viewport={"width": 1280, "height": 720})
        ctx.add_init_script(FAKE_LG)
        p = ctx.new_page()
        p.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
        p.goto((ROOT / "tvapps" / "shell" / "index.html").as_uri())

        wait_js(p, "document.querySelectorAll('#found .f').length > 0", 30000)
        check("127.0.0.5:1111" in p.inner_text("#found"), "the network search finds SignalBox")
        check(p.evaluate("document.activeElement !== null && document.querySelector('#found .f').className.indexOf('on') >= 0"), "the server it found has focus")
        p.wait_for_timeout(300)
        p.screenshot(path=str(OUT / "70-lg-setup.png"))

        # Type the dev server's address instead
        p.keyboard.press("ArrowDown")
        check(p.evaluate("document.activeElement.id") == "addr", "Down moves to the address box")
        p.keyboard.type(base.replace("http://", ""))
        p.keyboard.press("Enter")
        p.wait_for_selector("#tv:not([hidden])")
        frame = p.frame_locator("#tv")
        frame.locator(".code").wait_for(timeout=15000)
        check(True, "the TV page shows inside the app (the server lets the app frame it)")
        src = p.get_attribute("#tv", "src")
        check("app=lg" in src and "OLED65C3" in src, f"the TV page is told it's in the LG app ({src})")
        check(p.evaluate("localStorage.getItem('sb.server')") == base, "the app remembers the server")
        p.wait_for_timeout(800)
        p.screenshot(path=str(OUT / "71-lg-pair.png"))

        # Change server, from the TV page
        frame.get_by_role("button", name="Change server").click()
        p.wait_for_selector("#setup:not([hidden])")
        check(p.evaluate("localStorage.getItem('sb.server')") is None, "Change server forgets the server and shows setup again")

        # Back on the TV page's first screen leaves the app
        wait_js(p, "document.querySelectorAll('#found .f').length > 0", 30000)
        p.keyboard.press("ArrowDown")
        p.keyboard.press("Control+a")
        p.keyboard.type(base.replace("http://", ""))
        p.keyboard.press("Enter")
        frame.locator(".code").wait_for(timeout=15000)
        p.locator("#tv").focus()
        frame.locator("body").press("Escape")
        wait_js(p, "window.__exited === true", 5000)
        check(True, "Back on the first page goes straight to the TV's Home screen (LG's rule, no 'Leave?' question)")

        # Starting again goes straight to the saved server
        p.reload()
        p.wait_for_selector("#tv:not([hidden])")
        check(True, "the next start opens the saved server")

        check(not errs, f"no errors {errs}")
        b.close()
finally:
    proc.terminate()
    stub.shutdown()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
