"""Theme music in the Roku app: it plays on a show's page, and not while there's a song on.

Run:  python3 tests/roku/theme.py     (what it needs: see drive.py)
"""
import os
import sys

os.environ["SB_MOCK_THEMES"] = "1"
os.environ["SB_MOCK_SONG_S"] = "60"
from drive import TV  # noqa: E402

failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


tv = TV()


def got(part):
    return len([r for r in tv.reqs if part in r and r.startswith("2")])


def until(part, s=15):
    for _ in range(s * 4):
        if got(part):
            return True
        tv.wait(0.25)
    return False


def open_show(sid):
    tv.pg.evaluate("(id) => brs.sendInput({ contentId: id, mediaType: 'series' })", sid)
    tv.wait(7)


try:
    tv.wait(8)
    tv.key("back", wait=7)  # skips the first-run questions
    open_show("10")
    check(until("stream/theme/10/"), "a show's page plays its theme")
    tv.key("down")
    tv.key("select", wait=3)
    tv.key("back", wait=3)
    check(got("tv/show/10/theme") == 1, "back from a season, it doesn't start over")
    tv.key("back", wait=3)
    # Settings: the line that turns it off
    tv.key("left", wait=1)
    tv.key("down", n=8, wait=0.9)
    tv.key("select", wait=3)
    tv.key("down", n=2, wait=0.8)
    tv.key("select", wait=3)
    tv.shot("theme-settings")
    tv.key("back", wait=1)
    # A song, then a show's page
    tv.key("back", wait=3)
    tv.key("left", wait=1)
    tv.key("down", n=4, wait=0.9)
    tv.key("select", wait=4)
    tv.shot("theme-music")
    tv.key("select", wait=4)
    tv.key("select", wait=4)
    tv.shot("theme-album")
    check(until("music/stream/"), "a song plays")
    open_show("11")
    tv.shot("theme-quiet")
    check(got("show/11/theme") == 0, "with a song on, a show's page keeps quiet")
    tv.key("play", wait=1)  # paused counts too
    tv.key("back", wait=2)
    pages = got("tv/show/10")
    open_show("10")
    tv.shot("theme-paused")
    check(got("tv/show/10") > pages and got("tv/show/10/theme") == 1, "nor with a paused one")
    check(not tv.errors(), f"no errors {tv.errors()[:4]}")
finally:
    tv.close()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
