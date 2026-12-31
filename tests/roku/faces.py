"""Moving profile pictures in the Roku app: on the first questions, the picture you're on moves once.

Run:  python3 tests/roku/faces.py     (what it needs: see drive.py)
"""
import io
import sys

from PIL import Image, ImageChops
from drive import TV

failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


class Shared(TV):
    """A shared TV, so it asks who's watching; Tanner is a rocket, and Mom a cat on teal"""
    def _pair(self, user, pw):
        start, _ = self._call("/api/tv/pair/start", {"deviceName": "Living Room TV"})
        _, ck = self._call("/api/login", {"username": user, "password": pw})
        ck = ck.split(";")[0]
        self._call("/api/tvs/link", {"code": start["code"], "shared": True}, ck)
        self._call("/api/me/avatar", {"avatar": "rocket"}, ck)
        _, mom = self._call("/api/login", {"username": "mom", "password": "mom-password-1"})
        self._call("/api/me/avatar", {"avatar": "cat", "bg": "teal"}, mom.split(";")[0])
        got, _ = self._call("/api/tv/pair/poll", {"pairId": start["pairId"], "poll": start["poll"]})
        return got


def watch(tv):
    got = []
    tv.pg.on("request", lambda r: got.append(r.url.split("/avatars/")[-1]) if "/avatars/" in r.url else None)
    return got


def area(tv, x, y, s):
    return Image.open(io.BytesIO(tv.pg.screenshot())).convert("RGB").crop((x, y, x + s, y + s))


def differ(a, b):
    return sum(1 for p in ImageChops.difference(a, b).convert("L").tobytes() if p > 60)


def plays(tv, x, y, s, name):
    """How much the picture changes in the next 2.4 s"""
    shots = []
    for n in range(7):
        shots.append(area(tv, x, y, s))
        if n == 2:
            tv.shot(name)
        tv.wait(0.2)
    return max(differ(shots[0], q) for q in shots[1:])


def questions():
    tv = TV()
    got = watch(tv)
    try:
        tv.wait(9)
        spot = (150 + 2 * 176 + 10, 500, 130)  # the ghost, inside its ring
        check("move/ghost.png" not in got, "nothing is fetched for a picture you aren't on")
        tv.key("right", wait=0.8)
        check(plays(tv, *spot, "faces-questions") > 150, "the picture you stop on moves")
        check("back/ghost.png" in got and "move/ghost.png" in got, "with its own color behind it")
        tv.wait(3)
        still = area(tv, *spot)
        tv.wait(1)
        check(differ(still, area(tv, *spot)) == 0, "once, and then it's still")
        check(not tv.errors(), f"no errors {tv.errors()[:4]}")
    finally:
        tv.close()


def who():
    tv = Shared()
    got = watch(tv)
    try:
        for _ in range(60):
            tv.wait(0.25)
            if any(g.startswith("move/") for g in got):
                break
        tv.wait(0.3)
        tv.shot("faces-who")
        check(any(g.startswith("move/") for g in got), "Who's watching: the first person's picture moves")
        tv.wait(3)
        tv.key("right", wait=0.9)
        changed = []
        shots = []
        for n in range(6):
            shots.append(Image.open(io.BytesIO(tv.pg.screenshot())).convert("RGB").crop((0, 440, 1920, 660)))
            if n == 2:
                tv.shot("faces-who-2")
            tv.wait(0.2)
        changed = max(differ(shots[0], q) for q in shots[1:])
        check({"move/rocket.png", "move/cat.png"} <= set(got) and changed > 300, f"and the next one's ({changed})")
        check("back/cat.png" not in got, "on a color they picked, only the drawing moves")
        check(not tv.errors(), f"no errors {tv.errors()[:4]}")
    finally:
        tv.close()


for part in sys.argv[1:] or ["questions", "who"]:
    {"questions": questions, "who": who}[part]()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
