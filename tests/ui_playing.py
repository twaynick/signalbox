"""Browser check for Now playing: music on Plex and Jellyfin, and stopping a stream.

Run:  python3 tests/ui_playing.py [out-dir]
"""
import json
import os
import subprocess
import sys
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


for name, size in (("computer", (1280, 900)), ("phone", (390, 844)), ("small phone", (320, 640))):
    srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env={**os.environ, "SB_MOCK_MUSIC": "1"})
    try:
        base = json.loads(srv.stdout.readline())["base"]
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_context(viewport={"width": size[0], "height": size[1]}).new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            np = page.locator("#playing")
            song = np.locator(".np-item", has_text="Weird Fishes/Arpeggi").filter(has_text="dad")
            song.wait_for(timeout=20000)
            check("Radiohead · In Rainbows" in song.inner_text() and "FLAC 920 kbps" in song.inner_text(), f"{name}: Plex music has its artist, album and format")
            box = song.locator(".poster").bounding_box()
            check(abs(box["width"] - box["height"]) < 1, f"{name}: the album cover is square")
            check(np.locator(".np-item", has_text="Kyoto").locator("button").count() == 0, f"{name}: no Stop for an app that can't be controlled")
            film = np.locator(".np-item", has_text="Paddington in Peru")
            stop = film.get_by_role("button", name="Stop Paddington in Peru for mom")
            check(stop.is_visible(), f"{name}: a movie has one")
            np.scroll_into_view_if_needed()
            page.wait_for_timeout(500)
            np.screenshot(path=str(OUT / f"playing-{name.replace(' ', '-')}.png"))
            out = page.evaluate("""() => { const c = document.querySelector('#playing').getBoundingClientRect();
                return [...document.querySelectorAll('#playing .np-item, #playing .np-item > *')].map((r) => [r.className, r.getBoundingClientRect()]).filter(([, b]) => b.left < c.left || b.right > c.right).map(([n, b]) => `${n} ${b.left}-${b.right}`); }""")
            check(not out, f"{name}: every row stays in the card ({out[:3]})")
            where = page.url
            stop.click()
            dlg = page.locator("dialog[open]")
            dlg.wait_for()
            check(page.url == where, f"{name}: pressing Stop doesn't open the movie")
            check("mom · Living Room Roku" in dlg.inner_text() or "MOM · LIVING ROOM ROKU" in dlg.inner_text(), f"{name}: it says whose stream it is")
            page.wait_for_timeout(400)
            page.screenshot(path=str(OUT / f"playing-stop-{name.replace(' ', '-')}.png"))
            dlg.get_by_role("button", name="Cancel").click()
            page.locator("dialog").wait_for(state="detached")
            check(film.count() == 1 and stop.is_enabled(), f"{name}: Cancel leaves it alone")
            stop.click()
            page.locator("dialog[open]").get_by_label("Message (optional)").fill("Dinner")
            page.locator("dialog[open]").get_by_role("button", name="Stop", exact=True).click()
            page.locator(".toast", has_text="Stopped Paddington in Peru").wait_for(timeout=10000)
            film.wait_for(state="detached", timeout=10000)
            check(np.locator(".np-item").count() >= 3, f"{name}: only that one is gone")
            check(not errors, f"{name}: no errors ({errors[:2]})")
            browser.close()
    finally:
        srv.terminate()
print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
