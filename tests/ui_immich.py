"""Browser check for the Immich library: browsing, picking, albums, the viewer, uploads, the trash, and a phone.

Run:  python3 tests/ui_immich.py [out-dir]
"""
import json
import subprocess
import sys
import tempfile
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


def watch(page):
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "415" not in m.text else None)
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    return errs


def context(b, **kw):
    ctx = b.new_context(accept_downloads=True, **kw)
    ctx.route("https://image.tmdb.org/**", lambda r: r.abort())
    ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
    return ctx


def sign_in(page, base, user, pw):
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_role("link", name="Library", exact=True)).to_be_visible()


files = Path(tempfile.mkdtemp())
(files / "one.jpg").write_bytes(b"1" * 5000)
(files / "video.mov").write_bytes(b"2" * (5 * 1024 * 1024))  # goes up in two parts
(files / "notes.txt").write_bytes(b"3" * 10)

dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = context(b, viewport={"width": 1360, "height": 900})
        page = ctx.new_page()
        sign_in(page, base, "tanner", "correct-horse-battery")
        toast = lambda text: expect(page.locator(".toast").filter(has_text=text).first).to_be_visible()

        # From the dashboard card
        card = page.locator("#photos")
        expect(card.locator("button.thumb")).to_have_count(8)
        card.locator("button.thumb").nth(1).click()
        view = page.get_by_role("dialog", name="Photo viewer")
        expect(view.locator(".phtitle b")).to_have_text("IMG_4199.HEIC")
        page.keyboard.press("Escape")
        expect(view).to_have_count(0)
        errs = watch(page)
        card.get_by_role("link", name="Open library").click()
        tiles = page.locator(".phw")
        expect(page.locator(".title-row .lbl")).to_have_text("57 photos · 5 videos")
        expect(page.locator(".phw .ph.vid .phdur").first).to_have_text("▶ 0:12")
        for _ in range(20):  # months load as you get to them
            page.mouse.wheel(0, 20000)
            page.wait_for_timeout(150)
            if tiles.count() == 62:
                break
        expect(tiles).to_have_count(62)
        check(page.locator(".phmonth").count() >= 6, "every month has its heading")
        page.evaluate("scrollTo(0, 0)")
        page.wait_for_timeout(300)

        # The viewer: favorite, details, description, delete
        tiles.nth(0).locator(".ph").click()
        view.get_by_role("button", name="Add to favorites").click()
        expect(view.get_by_role("button", name="Remove from favorites")).to_be_visible()
        page.keyboard.press("i")
        info = page.locator(".phinfo")
        expect(info).to_contain_text("Tyler, Texas, United States")
        info.get_by_label("Description").fill("Hello i there")
        info.get_by_role("button", name="Save").click()
        toast("Saved")
        expect(info.get_by_label("Description")).to_have_value("Hello i there")
        expect(info.get_by_role("link", name="Emma")).to_be_visible()
        page.screenshot(path=str(OUT / "76-immich-viewer.png"))
        before = page.locator(".phtitle b").inner_text()
        view.get_by_role("button", name="Delete", exact=True).click()
        toast("Moved to the trash")
        expect(page.locator(".phtitle b")).not_to_have_text(before)
        page.keyboard.press("Escape")
        expect(tiles).to_have_count(61)
        expect(page.locator(".title-row .lbl")).to_have_text("61 items")

        # A video plays
        page.locator(".ph.vid").first.click()
        waited = 0
        while not page.evaluate("(() => { const v = document.querySelector('.phstage video'); return !!v && v.readyState >= 2; })()") and waited < 10000:
            page.wait_for_timeout(200)
            waited += 200
        check(waited < 10000, "the video plays in the viewer")
        page.keyboard.press("Escape")

        # Picking several: shift picks the ones between
        tiles.nth(1).hover()
        tiles.nth(1).locator(".phck").click()
        tiles.nth(4).locator(".ph").click(modifiers=["Shift"])
        bar = page.get_by_role("toolbar", name="Selected photos")
        expect(bar).to_contain_text("4 selected")
        page.screenshot(path=str(OUT / "76-immich-select.png"))
        bar.get_by_role("button", name="Add to album").click()
        dlg = page.get_by_role("dialog", name="Add 4 items to an album")
        check(dlg.get_by_text("Mom's garden").count() == 0, "an album you can only look at isn't offered")
        dlg.get_by_label("Name for a new album").fill("Snow day")
        dlg.get_by_role("button", name="Make a new album").click()
        toast("Added 4 to Snow day")
        expect(bar).to_be_hidden()
        page.get_by_role("button", name="Select", exact=True).click()
        page.get_by_role("button", name="Select all").first.click()
        with page.expect_download() as d:
            bar.get_by_role("button", name="Download").click()
        check(d.value.suggested_filename.endswith(".zip"), f"several come as one zip ({d.value.suggested_filename})")
        bar.get_by_role("button", name="Done").click()
        tiles.nth(0).hover()
        tiles.nth(0).locator(".phck").click()
        bar.get_by_role("button", name="Archive").click()
        toast("Archived")
        expect(tiles).to_have_count(60)

        # Albums
        page.get_by_role("link", name="Albums", exact=True).click()
        page.screenshot(path=str(OUT / "76-immich-albums.png"))
        page.locator(".phalb").filter(has_text="Snow day").click()
        expect(tiles).to_have_count(4)
        page.locator("input[type=file]").set_input_files([str(files / "one.jpg"), str(files / "video.mov"), str(files / "notes.txt")])
        up = page.get_by_role("region", name="Uploads")
        expect(up).to_contain_text("Upload finished")
        expect(up).to_contain_text("2 added · 1 didn't work")
        expect(up).to_contain_text("notes.txt Immich doesn't support that kind of file")
        expect(tiles).to_have_count(6)
        page.screenshot(path=str(OUT / "76-immich-upload.png"))
        up.get_by_role("button", name="Close").click()
        tiles.nth(5).hover()
        tiles.nth(5).locator(".phck").click()
        bar.get_by_role("button", name="Take out of album").click()
        expect(tiles).to_have_count(5)
        page.get_by_role("button", name="Edit", exact=True).click()
        page.get_by_role("dialog", name="Edit album").get_by_label("Album name").fill("Snow week")
        page.get_by_role("dialog", name="Edit album").get_by_role("button", name="Save").click()
        expect(page.locator(".title-row h1")).to_have_text("Snow week")
        page.get_by_role("button", name="Delete album").click()
        page.get_by_role("dialog").get_by_role("button", name="Delete album").click()
        expect(page.locator(".phalb")).to_have_count(2)
        # A shared album can be looked at, not changed
        page.locator(".phalb").filter(has_text="Mom's garden").click()
        expect(tiles).to_have_count(1)
        check(page.get_by_role("button", name="Delete album").count() == 0, "no Delete album on someone else's")
        tiles.first.locator(".ph").click()
        expect(view.get_by_role("button", name="Add to an album")).to_be_visible()
        check(view.get_by_role("button", name="Delete", exact=True).count() == 0, "no Delete on someone else's photo")
        page.keyboard.press("Escape")

        # People, search, favorites, archive
        page.get_by_role("link", name="People", exact=True).click()
        page.get_by_role("link", name="Add a name").click()
        page.get_by_role("button", name="Add a name").click()
        page.get_by_role("dialog").get_by_label("Name").fill("Jake")
        page.get_by_role("dialog").get_by_role("button", name="Save").click()
        expect(page.locator(".title-row h1")).to_have_text("Jake")
        page.get_by_label("Search your photos").fill("dog")
        page.keyboard.press("Enter")
        expect(page.locator(".title-row h1")).to_have_text("“dog”")
        page.wait_for_timeout(600)
        check(tiles.count() > 6, f"search goes on to the next page ({tiles.count()})")
        page.get_by_role("link", name="Archive", exact=True).click()
        expect(tiles).to_have_count(2)

        # The trash: restore, and deleting for good asks first
        page.get_by_role("link", name="Trash", exact=True).click()
        expect(tiles).to_have_count(2)
        page.screenshot(path=str(OUT / "76-immich-trash.png"))
        tiles.nth(0).locator(".ph").click()
        view.get_by_role("button", name="Restore").click()
        expect(view.locator(".phacts")).to_be_visible()
        view.get_by_role("button", name="Delete for good").click()
        sure = page.get_by_role("dialog", name="Delete this photo for good?")
        page.keyboard.press("Escape")
        expect(sure).to_have_count(0)
        expect(view).to_be_visible()
        view.get_by_role("button", name="Delete for good").click()
        sure.get_by_role("button", name="Delete for good").click()
        expect(view).to_have_count(0)
        expect(page.get_by_text("The trash is empty.")).to_be_visible()

        # The photo folders are still there
        page.get_by_role("link", name="Folders").click()
        expect(page.locator(".phmonth").first).to_have_text("May 2026")
        check(not errs, f"no errors {errs}")
        ctx.close()

        # A phone
        ctx = context(b, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        ph = ctx.new_page()
        sign_in_err = watch(ph)
        ph.goto(base)
        ph.fill("#user", "tanner")
        ph.fill("#pw", "correct-horse-battery")
        ph.get_by_role("button", name="Sign in").click()
        ph.locator(".tabbar").get_by_role("link", name="Photos").tap()
        expect(ph.locator(".phw").first).to_be_visible()
        ph.wait_for_timeout(500)
        check(ph.evaluate("document.documentElement.scrollWidth <= 390"), "phone: no sideways scroll")
        ph.screenshot(path=str(OUT / "76-immich-phone.png"))
        ph.locator(".ph").nth(1).tap()
        for name in ["Add to favorites", "Add to an album", "Archive", "Delete", "Details", "Download the original", "Close"]:
            x = ph.locator(f'.phview .vbtn[aria-label="{name}"]').bounding_box()
            check(x["x"] >= 0 and x["x"] + x["width"] <= 390 and x["width"] >= 40, f"phone: {name} fits")
        ph.screenshot(path=str(OUT / "76-immich-phone-viewer.png"))
        ph.locator(".phview").get_by_label("Close").tap()
        ph.get_by_role("button", name="Select", exact=True).tap()
        ph.locator(".ph").nth(0).tap()
        ph.locator(".ph").nth(2).tap()
        expect(ph.get_by_role("toolbar", name="Selected photos")).to_contain_text("2 selected")
        ph.screenshot(path=str(OUT / "76-immich-phone-select.png"))
        check(not [e for e in sign_in_err if "tmdb" not in e and "ERR_FAILED" not in e], f"phone: no errors {sign_in_err}")
        ctx.close()

        # Someone else gets the folders, and nothing of Immich
        ctx = context(b, viewport={"width": 1280, "height": 900})
        page = ctx.new_page()
        sign_in(page, base, "mom", "mom-password-1")
        page.goto(base + "/#/immich")
        page.wait_for_timeout(500)
        check(page.locator(".phw").count() == 0, "another person can't open the Immich library")
        page.get_by_role("link", name="Photos", exact=True).first.click()
        expect(page.locator(".phmonth").first).to_be_visible()
        check(page.get_by_role("link", name="Immich").count() == 0, "and isn't offered it")
        ctx.close()
        b.close()
finally:
    dev.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
