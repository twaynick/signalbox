"""Browser check for a Proxmox machine's page (charts, snapshots, backups, settings, tasks) and a node's page.

Run:  python3 tests/ui_proxmox.py [out-dir] [size]
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
ONLY = sys.argv[2] if len(sys.argv) > 2 else ""  # computer, phone or phone-small: just that one
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def run(browser, base, name, size):
    page = browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=size[0] < 600).new_page()
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "404" not in m.text and "ERR_" not in m.text else None)
    page.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
    page.goto(base)
    page.fill("#user", "tanner")
    page.fill("#pw", "correct-horse-battery")
    page.get_by_role("button", name="Sign in").click()
    card = page.locator("#servers")
    row = card.locator(".guest").filter(has_text="signalbox")
    row.wait_for()
    page.wait_for_timeout(1500)
    if size[0] < 720:  # long cards fold on phones
        card.get_by_role("button", name="Show").last.click()
    row.locator(".pve-open").click()
    dlg = page.locator("dialog.pve-sheet").first
    toast = lambda text: expect(page.locator(".toast").filter(has_text=text).first).to_be_visible(timeout=20000)

    def fits(what):
        page.wait_for_timeout(350)
        page.screenshot(path=str(OUT / f"proxmox-{name}-{what}.png"))
        d = dlg.evaluate("e => [e.scrollWidth, e.clientWidth, [...e.querySelectorAll('.btn, .seg button')].filter(b => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)]")
        check(d[0] <= d[1] and not d[2], f"{name}: {what} fits {d}")

    expect(dlg).to_contain_text("Running")
    expect(dlg.locator(".pve-chart svg")).to_have_count(4)
    expect(dlg.get_by_role("button", name="192.168.1.60")).to_be_visible()
    expect(dlg).to_contain_text("machine SignalBox runs on")
    fits("overview")
    svg = dlg.locator(".pve-chart svg").first
    svg.scroll_into_view_if_needed()
    b = svg.bounding_box()
    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + 20)
    check("·" in dlg.locator(".pve-chart .meta").first.inner_text(), f"{name}: pointing at a chart says what it was then")
    dlg.get_by_role("button", name="Week", exact=True).click()
    expect(dlg.get_by_role("button", name="Week", exact=True)).to_have_attribute("aria-pressed", "true")
    dlg.get_by_role("button", name="Bigger").click()
    dlg.locator(".pve-grow").first.scroll_into_view_if_needed()
    fits("settings")
    dlg.get_by_label("Memory in MB").fill(str(6000 + size[0]))  # the sizes share one pretend Proxmox, and an unchanged number isn't saved
    dlg.get_by_role("button", name="Save", exact=True).click()
    toast("Saved signalbox")

    dlg.get_by_role("button", name="Snapshots", exact=True).click()
    dlg.get_by_label("Snapshot name").fill("before-update")
    dlg.get_by_label("Note", exact=True).fill("Before the update")
    dlg.get_by_role("button", name="Take a snapshot").click()
    toast("Snapshot of signalbox taken")
    snap = dlg.locator(".pve-item").filter(has_text="before-update")
    expect(snap).to_contain_text("the latest")
    snap.get_by_role("button", name="Go back").click()
    expect(snap.get_by_role("button", name="Lose everything since?")).to_be_visible()
    fits("snapshots")
    snap.get_by_role("button", name="Lose everything since?").click()
    toast("signalbox is back at before-update")
    snap.get_by_role("button", name="Delete").click()
    snap.get_by_role("button", name="Delete before-update?").click()
    expect(dlg).to_contain_text("No snapshots yet", timeout=20000)

    dlg.get_by_role("button", name="Backups", exact=True).click()
    expect(dlg).to_contain_text("It's in a scheduled backup")
    n = dlg.locator(".pve-item").count()
    dlg.get_by_role("button", name="Back up now").click()
    expect(dlg.locator(".pve-busy")).to_contain_text("42%", timeout=20000)
    page.screenshot(path=str(OUT / f"proxmox-{name}-backing-up.png"))
    toast("signalbox is backed up")
    expect(dlg.locator(".pve-item")).to_have_count(n + 1)
    dlg.locator(".pve-item").last.get_by_role("button", name="Restore").click()
    dlg.get_by_role("button", name="Replace signalbox").first.click()
    expect(dlg).to_contain_text("Shut down signalbox first")
    fits("backups")
    dlg.get_by_role("button", name="As a copy").last.click()
    dlg.get_by_role("button", name="Restore a copy").last.click()
    dlg.get_by_role("button", name="Sure?").last.click()
    toast("The copy is ready")
    dlg.get_by_role("button", name="Tasks", exact=True).click()
    expect(dlg.locator(".pve-task")).to_have_count(1)
    dlg.get_by_role("button", name="Close").click()
    expect(page.locator("dialog.pve-sheet")).to_have_count(0)

    card.locator(".node").first.locator(".pve-open").click()
    expect(dlg).to_contain_text("Proxmox VE 9.1.2")
    expect(dlg.locator(".pve-stores")).to_contain_text("local-lvm")
    expect(dlg).to_contain_text("2 updates are waiting")
    fits("node")
    dlg.locator(".pve-stores").scroll_into_view_if_needed()
    fits("node-storage")
    dlg.get_by_role("button", name="Tasks", exact=True).click()
    bad = dlg.locator(".pve-task").filter(has_text="Failed")
    expect(bad).to_contain_text("homeassistant (100)")
    fits("node-tasks")
    bad.click()
    logs = page.locator("dialog.pve-sheet").nth(1)
    expect(logs).to_contain_text("Failed: unable to create CT 120 - no space left on device")
    expect(logs.locator(".pve-log")).to_contain_text("Logical volume")
    page.screenshot(path=str(OUT / f"proxmox-{name}-log.png"))
    logs.get_by_role("button", name="Close").click()
    dlg.get_by_role("button", name="Close").click()

    # The other node is off
    card.locator(".node").nth(1).locator(".pve-open").click()
    dlg.get_by_role("button", name="Wake it up").click()
    dlg.get_by_role("button", name="Wake pve2?").click()
    toast("Sent pve2 a wake-up call")
    check(not errors, f"{name}: no errors ({errors[:2]})")


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True, env={**os.environ, "SB_MOCK_PVE2": "offline"})
try:
    info = json.loads(srv.stdout.readline())
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name, size in (("computer", (1280, 900)), ("phone", (393, 852)), ("phone-small", (320, 640))):
            if ONLY and name != ONLY:
                continue
            try:
                run(browser, info["base"], name, size)
            except Exception as e:  # noqa: BLE001
                check(False, f"{name}: {str(e)[:600]}")
        browser.close()
finally:
    srv.terminate()
print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
