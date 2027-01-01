"""Who's watching in the Roku app on a shared TV: the order set on the web, and adding a profile.

Run:  python3 tests/roku/profiles.py     (what it needs: see drive.py)
"""
import json
import sys
import urllib.request

from drive import TV

failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


class Shared(TV):
    """A shared TV, so it asks who's watching"""
    def _pair(self, user, pw):
        start, _ = self._call("/api/tv/pair/start", {"deviceName": "Living Room TV"})
        _, ck = self._call("/api/login", {"username": user, "password": pw})
        self.ck = ck.split(";")[0]
        self._call("/api/tvs/link", {"code": start["code"], "shared": True}, self.ck)
        self._call("/api/me/avatar", {"avatar": "rocket"}, self.ck)
        for n in range(getattr(self, "guests", 0)):
            self._call("/api/people", {"displayName": f"Guest {n + 1}", "username": f"guest{n + 1}", "password": "guest-password-1"}, self.ck)
        if getattr(self, "pin", ""):
            self._call("/api/me/pin", {"pin": self.pin}, self.ck)
        people, _ = self._call("/api/people", None, self.ck)
        self.ids = {p["displayName"]: p["id"] for p in people["people"]}
        self._call("/api/people/order", {"order": [self.ids["Mom"], self.ids["Jake"]]}, self.ck)
        got, _ = self._call("/api/tv/pair/poll", {"pairId": start["pairId"], "poll": start["poll"]})
        self.tok = got["token"]
        return got

    def names(self):
        r = urllib.request.Request(self.base + "/api/tv/me", headers={"Authorization": f"Bearer {self.tok}"})
        return [p["name"] for p in json.loads(urllib.request.urlopen(r).read())["profiles"]]

    def picked(self):
        return self.sent[-1] if self.sent else ""

    def ready(self):
        self.sent = []
        self.pg.on("request", lambda q: self.sent.append(q.headers["x-signalbox-profile"]) if q.headers.get("x-signalbox-profile") else None)
        for _ in range(60):
            self.wait(0.25)
            if any("tv/me" in x for x in self.reqs):
                break
        self.wait(3)

    def type(self, text):
        for c in text:
            self.pg.keyboard.press(c)
            self.wait(0.15)


def order():
    """The order set on the web, and picking someone"""
    tv = Shared()
    try:
        tv.ready()
        tv.shot("profiles-who")
        tv.key("down")
        tv.key("right")
        tv.key("select", wait=4)
        tv.shot("profiles-picked")
        check(tv.names() == ["Mom", "Jake", "Tanner"], f"the order from the web {tv.names()}")
        check(tv.picked() == str(tv.ids["Jake"]), "the second one is Jake")
        check(not tv.errors(), f"no errors {tv.errors()[:4]}")
    finally:
        tv.close()


def add():
    tv = Shared()
    try:
        tv.ready()
        tv.key("right", n=3)
        tv.shot("profiles-add")
        tv.key("select", wait=1.5)
        tv.shot("profiles-name")
        tv.type("zoe")
        tv.shot("profiles-name-2")
        tv.key("down", n=4, wait=0.8)
        tv.shot("profiles-next")
        tv.key("select", wait=1.2)
        tv.shot("profiles-limit")
        tv.key("down", n=2)
        tv.key("select", wait=5)
        tv.shot("profiles-welcome")
        check([n.lower() for n in tv.names()] == ["mom", "jake", "tanner", "zoe"], f"she's there {tv.names()}")
        check(any("profiles/add" in x and x.startswith("200") for x in tv.reqs), "added")
        check(not tv.errors(), f"no errors {tv.errors()[:4]}")
    finally:
        tv.close()


def many():
    """Two rows, and an admin's PIN to add someone"""
    class Full(Shared):
        guests = 5
        pin = "2468"
    tv = Full()
    try:
        tv.ready()
        tv.shot("profiles-two-rows")
        tv.key("down")
        tv.key("right", n=5)
        tv.shot("profiles-two-rows-add")
        tv.key("select", wait=1.5)
        tv.type("sam")
        tv.key("down", n=4, wait=0.8)
        tv.shot("profiles-next")
        tv.key("select", wait=1.2)
        tv.key("select", wait=1.5)
        tv.shot("profiles-pin")
        check("Sam" not in [n.title() for n in tv.names()] and not any("profiles/add" in x for x in tv.reqs), "the PIN comes before anything is added")
        check(not tv.errors(), f"no errors {tv.errors()[:4]}")
    finally:
        tv.close()


for part in sys.argv[1:] or ["order", "add", "many"]:
    {"order": order, "add": add, "many": many}[part]()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
