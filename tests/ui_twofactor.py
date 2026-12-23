"""Browser check for two-factor sign-in: turning it on, the code step, recovery codes, People, and the TV page.

Run:  python3 tests/ui_twofactor.py [out-dir]
"""
import base64
import hashlib
import hmac
import json
import re
import struct
import subprocess
import sys
import time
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


def code(secret, off=0):
    mac = hmac.new(base64.b32decode(secret), struct.pack(">Q", int(time.time() // 30) + off), hashlib.sha1).digest()
    at = mac[19] & 15
    return str((struct.unpack(">I", mac[at:at + 4])[0] & 0x7FFFFFFF) % 1000000).zfill(6)


used = set()


def fresh(secret):
    """A code that wasn't used yet (each works once), waiting for the next one if needed."""
    for _ in range(70):
        c = code(secret)
        if c not in used:
            used.add(c)
            return c
        time.sleep(1)
    raise RuntimeError("no new code")


def wrong(secret):
    near = {code(secret, d) for d in range(-2, 3)}
    return next(c for c in ("000000", "111111", "222222", "333333", "444444", "555555") if c not in near)


MOM = ("mom", "mom-password-1")


def password_step(page, base, user, pw):
    page.goto(base)
    page.fill("#user", user)
    page.fill("#pw", pw)
    page.get_by_role("button", name="Sign in").click()


dev = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
base = json.loads(dev.stdout.readline())["base"]
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        errs = []

        def context(**kw):
            c = b.new_context(**kw)
            c.route("https://image.tmdb.org/**", lambda r: r.abort())
            c.add_init_script("try { sessionStorage.setItem('sb.drawn', '1') } catch (e) {}")
            return c

        def watch(pg):
            pg.on("pageerror", lambda e: errs.append(str(e)))
            return pg

        # ---------- Turning it on ----------
        ctx = context(viewport={"width": 1100, "height": 900})
        page = watch(ctx.new_page())
        password_step(page, base, *MOM)
        expect(page.locator("header .me")).to_be_visible()
        page.goto(f"{base}/#/account")
        card = page.locator("#my-tfa")
        expect(card.locator(".card-head .lbl")).to_have_text("Off")
        card.get_by_role("button", name="Turn on").click()
        card.locator("input[type=password]").fill("wrong-password")
        card.get_by_role("button", name="Next").click()
        expect(card.locator(".msg.err")).to_have_text("That password isn't right")
        card.locator("input[type=password]").fill(MOM[1])
        card.get_by_role("button", name="Next").click()
        expect(card.locator(".tfa-qr")).to_be_visible()
        check(page.evaluate("document.querySelector('.tfa-qr').naturalWidth") > 100, "the QR code is drawn")
        secret = card.locator(".tfa-key").inner_text().replace(" ", "")
        check(card.get_by_role("link", name="Open in my app").get_attribute("href").startswith("otpauth://totp/SignalBox:mom?secret=" + secret), "a link opens the authenticator app on the same phone")
        card.scroll_into_view_if_needed()
        card.screenshot(path=str(OUT / "tfa-scan.png"))
        card.locator(".code-input").fill(wrong(secret))
        card.get_by_role("button", name="Turn on").click()
        expect(card.locator(".msg.err")).to_contain_text("That code isn't right")
        card.locator(".code-input").fill(fresh(secret))
        card.get_by_role("button", name="Turn on").click()
        expect(card.locator(".tfa-codes li")).to_have_count(10)
        recovery = card.locator(".tfa-codes li").all_inner_texts()
        card.screenshot(path=str(OUT / "tfa-recovery.png"))
        with page.expect_download() as dl:
            card.get_by_role("link", name="Download").click()
        saved = Path(dl.value.path()).read_text()
        check(all(c in saved for c in recovery), "the downloaded file has every recovery code")
        card.get_by_role("button", name="I saved them").click()
        expect(card.locator(".card-head .lbl")).to_have_text("On")
        expect(card).to_contain_text("10 recovery codes left.")
        card.screenshot(path=str(OUT / "tfa-on.png"))

        # ---------- Signing in on a phone ----------
        ph_ctx = context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        ph = watch(ph_ctx.new_page())
        password_step(ph, base, *MOM)
        box = ph.locator("#tfa")
        expect(box).to_be_focused()
        check(box.get_attribute("autocomplete") == "one-time-code" and box.get_attribute("inputmode") == "numeric", "the phone can fill the code in, and shows a number keyboard")
        ph.screenshot(path=str(OUT / "tfa-phone-code.png"))
        box.fill(wrong(secret))  # six digits send themselves
        expect(ph.locator(".msg.err")).to_contain_text("That code isn't right")
        ph.get_by_role("button", name="Back").click()
        expect(ph.locator("#user")).to_be_visible()
        password_step(ph, base, *MOM)
        ph.locator("#tfa").fill(fresh(secret))
        expect(ph.locator("header .me")).to_be_visible()
        check(True, "the right code signs in without pressing anything")
        ph.goto(f"{base}/#/account")
        expect(ph.locator("#my-tfa .card-head .lbl")).to_have_text("On")
        check(ph.evaluate("document.documentElement.scrollWidth <= innerWidth"), "nothing sticks out on a phone")

        # ---------- A recovery code ----------
        r_ctx = context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        rp = watch(r_ctx.new_page())
        password_step(rp, base, *MOM)
        rp.get_by_role("button", name="Use a recovery code").click()
        check(rp.locator("#tfa").get_attribute("inputmode") == "text", "a recovery code gets the letter keyboard")
        rp.locator("#tfa").fill(recovery[0])
        rp.screenshot(path=str(OUT / "tfa-phone-recovery.png"))
        rp.get_by_role("button", name="Sign in").click()
        expect(rp.locator(".toast")).to_contain_text("You have 9 left")

        # ---------- The TV page ----------
        tv_ctx = context(viewport={"width": 1920, "height": 1080})
        tv = watch(tv_ctx.new_page())
        tv.goto(base + "/tv/")
        tv.wait_for_function("(() => { const c = document.querySelector('.code'); return c && !c.textContent.includes('·'); })()")

        def k(key):
            tv.keyboard.press(key)
            tv.wait_for_timeout(250)

        k("Enter")
        tv.wait_for_selector("#tv-user")
        tv.keyboard.type(MOM[0])
        k("Enter")
        tv.keyboard.type(MOM[1])
        k("Enter")
        tv.wait_for_selector(".pinbox")
        check(tv.locator(".pdot").count() == 6, "the TV asks for six digits")
        tv.keyboard.type(wrong(secret)[:3])
        tv.wait_for_timeout(300)
        tv.screenshot(path=str(OUT / "tfa-tv.png"))
        tv.keyboard.type(wrong(secret)[3:])
        tv.wait_for_selector(".pinbox p.bad")
        check("isn't right" in tv.inner_text(".pinbox p.bad"), "a wrong code asks again and says why")
        k("Escape")
        check(tv.locator(".pinbox").count() == 0 and tv.locator("#tv-user").is_visible(), "Back goes to the sign-in boxes")
        tv.get_by_role("button", name="Sign in").click()
        tv.wait_for_selector(".pinbox")
        tv.keyboard.type(fresh(secret))
        tv.wait_for_selector(".pinbox", state="detached")
        tv.wait_for_selector(".welcome, .rail", timeout=8000)
        check(True, "the right code links the TV")

        # ---------- An admin helping someone who lost their phone ----------
        a_ctx = context(viewport={"width": 1100, "height": 900})
        a = watch(a_ctx.new_page())
        password_step(a, base, "tanner", "correct-horse-battery")
        expect(a.locator("header .me")).to_be_visible()
        check(True, "people without it sign in with just a password")
        a.goto(f"{base}/#/settings/people")
        btn = a.get_by_role("button", name="Turn off two-factor sign-in for Mom")
        expect(btn).to_have_count(1)
        btn.scroll_into_view_if_needed()
        a.screenshot(path=str(OUT / "tfa-people.png"))
        btn.click()
        btn.click()
        expect(btn).to_have_count(0)
        page.goto(f"{base}/#/")
        page.goto(f"{base}/#/account")
        expect(page.locator("#my-tfa .card-head .lbl")).to_have_text("Off")

        # ---------- Turning it off yourself, with a code ----------
        a.goto(f"{base}/#/account")
        card = a.locator("#my-tfa")
        card.get_by_role("button", name="Turn on").click()
        card.locator("input[type=password]").fill("correct-horse-battery")
        card.get_by_role("button", name="Next").click()
        s2 = card.locator(".tfa-key").inner_text().replace(" ", "")
        card.locator(".code-input").fill(fresh(s2))
        card.get_by_role("button", name="Turn on").click()
        rec2 = card.locator(".tfa-codes li").first.inner_text()
        card.get_by_role("button", name="I saved them").click()
        card.get_by_role("button", name="Turn off").click()
        card.locator("input[type=password]").fill("correct-horse-battery")
        card.locator("input:not([type=password])").fill(rec2)
        card.get_by_role("button", name="Turn off").click()
        expect(card.locator(".card-head .lbl")).to_have_text("Off")
        check(not errs, f"no page errors {errs[:3]}")
        b.close()
finally:
    dev.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
