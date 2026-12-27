"""Settings > Home rows on the Roku, in the simulator (see drive.py for what it needs).

Run:  python3 tests/roku/homerows.py
"""
import json
import sys
import urllib.request

from drive import TV as Base

failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


class TV(Base):
    def _pair(self, user, pw):
        self.tok = super()._pair(user, pw)
        self.ask("/api/tv/avatar", {"avatar": "fox"})
        self.ask("/api/tv/welcome", {})
        return self.tok

    def ask(self, path, body=None):
        h = {"Content-Type": "application/json", "X-SignalBox": "1", "Authorization": f"Bearer {self.tok['token']}"}
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method="POST" if body is not None else "GET")
        return json.loads(urllib.request.urlopen(req).read())

    def rows(self):
        return [(r["id"], r["on"]) for r in self.ask("/api/tv/rows")["rows"]]

    def saved(self, i, want):
        """Waits for a line to be what it should be: on a busy computer a save takes a moment"""
        for _ in range(16):
            if self.rows()[i] == want:
                return True
            self.wait(0.5)
        return False


tv = TV()
try:
    tv.wait(12)
    tv.shot("rows-1-home")
    usual = tv.rows()
    print("     usual:", usual)
    # Settings is the last page in the menu
    tv.key("left", wait=2)
    tv.key("down", n=8, wait=1.1)
    tv.shot("rows-2-menu")
    tv.key("select", wait=3)
    tv.key("down", n=2, wait=1.1)
    tv.shot("rows-3-settings")
    tv.key("right", n=3, wait=1.1)
    tv.shot("rows-4-button")
    tv.key("down", wait=1.1)  # the second line of buttons, and back
    tv.shot("rows-4b-second-line")
    tv.key("up", wait=1.1)  # to the nearest button, Name
    tv.key("right", wait=1.1)
    tv.shot("rows-4c")
    tv.key("select", wait=2)
    tv.shot("rows-5-page")
    tv.key("right", wait=1.1)  # Up is off on the first line: this is Down
    tv.key("select", wait=1.8)
    check(tv.saved(0, usual[1]) and tv.saved(1, usual[0]), f"the first two swapped {tv.rows()[:2]}")
    tv.key("down", n=2, wait=1.1)
    tv.key("left", n=2, wait=1.1)
    tv.key("select", wait=1.8)
    check(tv.saved(3, (usual[3][0], False)), f"the fourth is hidden {tv.rows()[3]}")
    tv.shot("rows-6-changed")
    # Back right after a change: it's still saved
    tv.key("down", wait=1.1)
    tv.key("select", wait=0.05)
    tv.key("back", wait=2.5)
    check(tv.saved(4, (usual[4][0], False)), f"saved, although Back came right after it {tv.rows()[4]}")
    tv.shot("rows-7-settings-again")
    tv.key("back", wait=4)
    tv.shot("rows-8-home-after")
    bad = [e for e in tv.errors() if "BRIGHTSCRIPT" in e or "Runtime" in e or "homerows" in e.lower() or "homescreen" in e.lower()]
    check(not bad, f"no errors {bad}")
finally:
    tv.close()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
