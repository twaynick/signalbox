"""Browser check for importing a zip into a repo, the key for sharing one, and deleting a tag.

Run:  python3 tests/ui_zip.py [out-dir]
"""
import io
import json
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def zipped(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        for n, t in files.items():
            z.writestr(n, t)
    return b.getvalue()


srv = subprocess.Popen(["node", "tests/dev.js"], cwd=ROOT, stdout=subprocess.PIPE, text=True)
try:
    info = json.loads(srv.stdout.readline())
    base = info["base"]
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for size, name in (({"width": 1440, "height": 1000}, "desktop"), ({"width": 390, "height": 844}, "phone")):
            ctx = browser.new_context(viewport=size, device_scale_factor=2 if name == "phone" else 1)
            ctx.add_init_script("try { sessionStorage.setItem('sb.drawn', '1'); localStorage.setItem('sb.openCards', '[\"github\"]') } catch (e) {}")
            page = ctx.new_page()
            page.set_default_timeout(8000)
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.goto(base)
            page.fill("#user", "tanner")
            page.fill("#pw", "correct-horse-battery")
            page.get_by_role("button", name="Sign in").click()
            card = page.locator("#github")
            row = lambda r: card.locator(f'[data-repo="{r}"]')
            dlg = page.get_by_role("dialog", name="Import zip")
            repo_dlg = page.locator('dialog.gh-sheet[open][aria-label="homelab"]')
            form = page.locator("dialog:not(.gh-sheet)")
            toast = lambda t: expect(page.locator("#toasts")).to_contain_text(t)
            shot = lambda n: dlg.screenshot(path=str(OUT / f"zip-{n}-{name}.png"))
            expect(row("homelab")).to_be_visible(timeout=15000)
            v = "1.0.0" if name == "desktop" else "1.1.0"
            repo = Path(info["repos"]) / "homelab"
            if name == "desktop":
                (repo / "compose/caddy.yml").write_text("services: {}\n")
                subprocess.run(["git", "tag", "v0.9.0", "origin/main"], cwd=repo, check=True)
            card.get_by_role("button", name="Import zip").click()
            expect(dlg.get_by_role("button", name="Pick a zip")).to_be_visible()
            expect(dlg).to_contain_text("SignalBox looks for the repo with the same files")
            page.wait_for_timeout(300)
            shot("first")
            data = zipped({"homelab-main/README.md": f"Version {v}\n", "homelab-main/package.json": json.dumps({"version": v}), "homelab-main/compose/caddy.yml": "services: {}\n", "homelab-main/.env.local": "X=1\n", "homelab-main/docs/" + "a-rather-long-file-name-" * 6 + ".md": v})
            dlg.locator("input[type=file]").set_input_files({"name": f"homelab-{v}.zip", "mimeType": "application/zip", "buffer": data})
            expect(dlg.get_by_role("button", name="Commit, push and tag")).to_be_enabled(timeout=15000)
            check(dlg.locator("select").input_value() == "d:homelab", "it picked the right repo by itself")
            expect(dlg.get_by_label("Commit message")).to_have_value(f"Version {v}")
            shot("plan")
            dlg.locator(".gh-list.add summary").click()
            over = dlg.evaluate("(e) => { const w = e.getBoundingClientRect().right; return [...e.querySelectorAll('*')].filter((x) => x.offsetParent && x.getBoundingClientRect().right > w + 1).map((x) => x.className || x.tagName) }")
            check(not over, f"{name}: nothing sticks out {over[:4]}")
            push = dlg.get_by_role("checkbox", name="Push main to GitHub")
            push.uncheck()
            expect(dlg.get_by_role("button", name="Commit", exact=True)).to_be_visible()
            push.check()
            dlg.get_by_role("button", name="Commit, push and tag").click()
            toast(f"Committed, pushed and tagged v{v}")
            expect(dlg).to_have_count(0)
            check((repo / "README.md").read_text() == f"Version {v}\n", "the files are in the repo")
            check(not (repo / ".env.local").exists(), "a file that may hold a password is left out")
            # Deleting a tag that's on GitHub
            row("homelab").locator(".gh-open").click()
            repo_dlg.get_by_role("button", name="Tags").click()
            repo_dlg.get_by_role("button", name=f"Delete v{v}").click()
            expect(form).to_contain_text("from GitHub")
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / f"zip-tag-{name}.png"))
            form.get_by_role("button", name="Delete").click()
            toast(f"Deleted the tag v{v}, on GitHub too")
            expect(repo_dlg.locator(".gh-body")).not_to_contain_text(f"v{v}")
            repo_dlg.get_by_role("button", name="Done").click()
            # From a repo that has nothing to commit or push: that repo is chosen already
            subprocess.run(["git", "-c", "user.name=x", "-c", "user.email=x@x", "stash", "-qu"], cwd=repo, check=True)
            card.locator('[data-repo="homelab"] .gh-open').click()
            expect(repo_dlg).to_contain_text("No changed files.")
            repo_dlg.get_by_role("button", name="Import zip").click()
            expect(dlg.locator("select")).to_have_value("d:homelab")
            expect(dlg).to_contain_text("The files go in homelab.")
            # Choosing one before the zip counts for more than what SignalBox would have guessed
            dlg.locator("select").select_option("d:dotfiles")
            dlg.locator("input[type=file]").set_input_files({"name": f"homelab-{v}.zip", "mimeType": "application/zip", "buffer": data})
            expect(dlg.get_by_role("button", name="Another zip")).to_be_visible(timeout=15000)
            check(dlg.locator("select").input_value() == "d:dotfiles", "the repo chosen first is used")
            expect(dlg.locator(".gh-lists")).to_be_visible(timeout=15000)
            # It's in homelab already, so there's nothing to commit, and one press gets rid of the zip
            dlg.locator("select").select_option("d:homelab")
            expect(dlg.locator(".gh-same")).to_contain_text("already has everything in this zip")
            check(not dlg.get_by_role("button", name="Commit").is_visible() and not dlg.get_by_label("Commit message").is_visible(), "no button that can't be pressed")
            page.wait_for_timeout(300)
            shot("same")
            dlg.get_by_role("button", name="Throw the zip away").click()
            toast("Threw the zip away")
            expect(dlg).to_have_count(0)
            check(page.evaluate("fetch('/api/github').then((r) => r.json()).then((d) => d.zips.length)") == 0, "the zip is gone")
            repo_dlg.get_by_role("button", name="Done").click()
            subprocess.run(["git", "stash", "pop", "-q"], cwd=repo, check=True)
            # Sharing from a phone
            card.get_by_role("button", name="Import zip").click()
            dlg.get_by_text("Send zips from the iPhone").click()
            if name == "desktop":
                dlg.get_by_role("button", name="Make a key").click()
            else:
                dlg.get_by_role("button", name="Make a new key").click()
                dlg.get_by_role("button", name="Replace the old key?").click()
            key = dlg.get_by_role("button", name="Copy Text").inner_text()
            check(key.startswith("Bearer sbzip_"), "the key shows once")
            shot("share")
            over = dlg.evaluate("(e) => { const w = e.getBoundingClientRect().right; return [...e.querySelectorAll('*')].filter((x) => x.offsetParent && x.getBoundingClientRect().right > w + 1).map((x) => x.className || x.tagName) }")
            check(not over, f"{name}: nothing sticks out of the steps {over[:4]}")
            req = urllib.request.Request(base + "/api/import", data=data, headers={"Authorization": key}, method="POST")
            check("is in SignalBox" in urllib.request.urlopen(req).read().decode(), "a shared zip arrives")
            dlg.get_by_role("button", name="Done").click()
            expect(card).to_contain_text("not in a repo yet")
            page.evaluate("document.querySelectorAll('.top, .tabbar').forEach((e) => { e.style.display = 'none' })")
            card.screenshot(path=str(OUT / f"zip-card-{name}.png"))
            z = page.evaluate("fetch('/api/github').then((r) => r.json()).then((d) => d.zips[0].id)")
            page.goto("about:blank")
            page.goto(f"{base}/#/?zip={z}")
            expect(dlg).to_contain_text("not in the zip", timeout=15000)
            check("zip=" not in page.url, "the address is a plain one again")
            page.evaluate("(id) => fetch('/api/github/act', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ what: 'zipforget', id }) })", z)
            check(not errs, f"no script errors {errs}")
            ctx.close()
        browser.close()
finally:
    srv.terminate()

print(f"\n{len(failures)} failures")
sys.exit(1 if failures else 0)
