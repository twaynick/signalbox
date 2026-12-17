"""Browser check: drives SignalBox (against the pretend services) in Chromium and saves screenshots.

Run:  python3 tests/ui.py [out-dir]
Fails on any console error, page error, or a page wider than a phone screen.
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "out")
OUT.mkdir(parents=True, exist_ok=True)
failures = []


def start(*args):
    p = subprocess.Popen(["node", "tests/dev.js", *args], cwd=ROOT, stdout=subprocess.PIPE, text=True)
    line = p.stdout.readline()
    return p, json.loads(line)


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def watch(page, label, allow=()):
    """Collects errors. `allow`: HTTP statuses this part of the test causes on purpose (a wrong code, a wrong key)."""
    errs = []
    def on_console(m):
        if m.type != "error":
            return
        if any(f"status of {s} " in m.text for s in allow):
            return
        errs.append(f"{label} console: {m.text}")
    page.on("console", on_console)
    page.on("pageerror", lambda e: errs.append(f"{label} pageerror: {e}"))
    return errs


# Seerr hands out TMDB poster addresses; answer them locally so tests don't need the internet
def _png(w, h, rgb):
    import struct, zlib
    row = b"\x00" + bytes(rgb) * w
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(row * h)) + chunk(b"IEND", b"")


GREY_PNG = _png(20, 30, (52, 60, 74))


def tmdb_stub(ctx):
    ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=200, content_type="image/png", body=GREY_PNG))
    return ctx


def no_sideways(page, what):
    w = page.evaluate("document.scrollingElement.scrollWidth")
    vw = page.evaluate("window.innerWidth")
    check(w <= vw + 1, f"{what}: no sideways scroll ({w} <= {vw})")


procs = []
try:
    full, info = start()
    blank, blank_info = start("--blank")
    procs += [full, blank]
    base = info["base"]

    with sync_playwright() as pw:
        b = pw.chromium.launch()

        # ---------- First run ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "setup", allow=(400, 403))
        page.goto(blank_info["base"])
        expect(page.get_by_role("heading", name="Welcome to SignalBox")).to_be_visible()
        page.screenshot(path=str(OUT / "01-setup.png"))
        page.fill("#code", "11112222")
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.fill("#pw2", "correct-horse-battery")
        page.get_by_role("button", name="Create admin account").click()
        expect(page.get_by_role("alert")).to_contain_text("setup code")
        page.fill("#code", blank_info["code"])
        page.fill("#dname", "Tanner")
        page.get_by_role("button", name="Create admin account").click()
        expect(page.get_by_text("You're in, Tanner.")).to_be_visible()
        page.screenshot(path=str(OUT / "02-connect-services.png"), full_page=True)
        # Connecting a service with the wrong key shows why
        radarr = page.locator("details.svc").first
        radarr.locator("input").first.fill(blank_info["mocks"]["radarr"])
        radarr.locator("input[type=password]").fill("wrong-key")
        radarr.get_by_role("button", name="Test and save").click()
        expect(radarr.get_by_role("alert")).to_contain_text("API key")
        radarr.locator("input[type=password]").fill("radarr-key")
        radarr.get_by_role("button", name="Test and save").click()
        expect(radarr.locator(".msg.ok")).to_contain_text("Connected")
        expect(radarr.locator("summary .pill")).to_contain_text("Connected")
        check(not errs, f"first run: no errors {errs}")
        ctx.close()

        # ---------- Admin on a desktop ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 1280, "height": 900}))
        page = ctx.new_page()
        errs = watch(page, "admin")
        page.goto(base)
        expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
        page.screenshot(path=str(OUT / "03-sign-in.png"))
        page.fill("#user", "tanner")
        page.fill("#pw", "correct-horse-battery")
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("heading", name="Now playing")).to_be_visible()
        expect(page.locator("#playing .np-row").first).to_be_visible()
        expect(page.get_by_text("Waiting for your OK")).to_be_visible()
        # Now playing, styled after twaynick-dashboard: server logo per row, S/E inline, coloured method, paused, times, Live, Mbps
        np = page.locator("#playing")
        expect(np.locator(".live-tag")).to_have_text("Live")
        expect(page.locator("#playing-sum")).to_have_text("33.1 Mbps total")
        sev = np.locator(".np-row").filter(has_text="Who Is Alive?")
        expect(sev.locator(".np-line")).to_contain_text("S2 · E3")
        expect(sev.locator(".np-meta .warn")).to_contain_text("Transcoding")
        expect(sev.locator(".np-times span").last).to_have_text("48:20")
        check(sev.locator(".np-srv").count() == 1, "each stream shows its server's logo")
        expect(np.locator(".np-row").filter(has_text="Paddington").locator(".np-meta .ok")).to_contain_text("Direct Play")
        expect(np.locator(".np-row").filter(has_text="Hello, Ms. Cobel").locator(".np-paused")).to_be_visible()
        t0 = sev.locator(".np-pos").inner_text()
        page.wait_for_timeout(2200)
        check(sev.locator(".np-pos").inner_text() != t0, "the playing stream's time ticks forward between polls")
        page.wait_for_timeout(1500)
        page.screenshot(path=str(OUT / "04-dashboard.png"), full_page=True)
        check(page.locator(".nl .count").inner_text() == "4", "pending badge shows 4 (2 here, 1 in Seerr, 1 in Pulsarr)")
        # Downloads card: speed, what's left, free disk, data used, speed limit buttons
        dl = page.locator("section.card").filter(has=page.get_by_role("heading", name="Downloads"))
        expect(dl.locator(".dl-stat").filter(has_text="Free disk")).to_contain_text("812.4 GB")
        expect(dl.locator(".dl-stat").filter(has_text="This month")).to_be_visible()
        dl.get_by_role("button", name="50%").click()
        expect(page.locator(".toast").filter(has_text="limited to 50%")).to_be_visible()
        expect(dl.get_by_role("button", name="50%")).to_have_attribute("aria-pressed", "true")
        dl.get_by_role("button", name="Full").click()
        expect(page.locator(".toast").filter(has_text="full speed")).to_be_visible()
        # Finished downloads still being unpacked, moved or imported
        pp = dl.locator(".pp-box")
        expect(pp).to_contain_text("Unpacking & moving")
        expect(pp.locator(".pp-row").filter(has_text="Wicked.2024")).to_contain_text("Unpacking · 30%")
        # Service tiles open the service itself; the gear goes to its settings
        svc = page.locator(".svc-tile").filter(has_text="Radarr")
        check(svc.locator(".svc-open").get_attribute("href").startswith("http://127.0.0.1:"), "Radarr tile opens Radarr")
        check(svc.locator(".svc-gear").get_attribute("href") == "#/settings/services?open=radarr", "gear opens Radarr settings")
        # Library card: find what you have, or add something new
        lib = page.locator(".libcard")
        logo = lib.locator("h2 .seg-logos")
        expect(logo).to_have_attribute("data-shows", "radarr sonarr")
        lib.get_by_role("button", name="Movies").click()
        expect(logo).to_have_attribute("data-shows", "radarr")
        lib.get_by_role("button", name="Shows").click()
        expect(logo).to_have_attribute("data-shows", "sonarr")
        lib.get_by_role("button", name="All", exact=True).click()
        expect(logo).to_have_attribute("data-shows", "radarr sonarr")
        lib.get_by_label("Search the library").fill("padd")
        expect(lib.locator(".pcard").filter(has_text="Paddington in Peru")).to_have_attribute("href", "#/movie/2")
        lib.get_by_role("button", name="Add new").click()
        lib.get_by_label("Search the library").fill("anora")
        expect(lib.locator(".res").filter(has_text="Anora").get_by_role("button", name="Add to my list")).to_be_visible()
        # Library page: On disk / Partial / Missing with counts, episode badges
        page.goto(base + "/#/library?tab=all")
        expect(page.locator("#lib-showing")).to_contain_text("Showing")
        expect(page.locator(".pcard").filter(has_text="The Bear").locator(".ebadge")).to_have_text("3/8")
        page.get_by_role("button", name="Missing").click()
        expect(page.locator(".pcard").filter(has_text="Nosferatu")).to_contain_text("Not on disk")
        page.screenshot(path=str(OUT / "04b-library-missing.png"), full_page=True)
        # Biggest first, with how much it all takes up
        page.get_by_role("button", name="On disk").click()
        page.get_by_label("Sort").select_option("size")
        expect(page.locator("#lib-showing")).to_contain_text("on disk")
        check("sort=size" in page.url, "the size sort is kept in the address")
        page.reload()
        expect(page.get_by_label("Sort")).to_have_value("size")

        # Prowlarr and Bazarr cards on the dashboard
        page.goto(base + "/#/")
        idx = page.locator("section.card").filter(has=page.get_by_role("heading", name="Indexers"))
        expect(idx).to_contain_text("TorrentPlace")
        expect(idx).to_contain_text("1/2")
        idx.get_by_role("button", name="Test all indexers").click()
        expect(idx).to_contain_text("1 of 2 indexers failed")
        subs = page.locator("section.card").filter(has=page.get_by_role("heading", name="Subtitles"))
        expect(subs).to_contain_text("Wicked")
        expect(subs).to_contain_text("ES")
        page.wait_for_timeout(400)
        idx.screenshot(path=str(OUT / "04c-indexers-card.png"))
        subs.screenshot(path=str(OUT / "04d-subtitles-card.png"))
        wk = page.locator("#plex-week")
        expect(wk).to_contain_text("Severance")
        expect(wk).to_contain_text("Paddington in Peru (2024)")
        expect(wk.locator(".stat").first).to_contain_text("14")
        check(wk.locator(".week-bars .wb").count() == 7, "Plex this week shows 7 day bars")
        wk.screenshot(path=str(OUT / "04f-plex-week.png"))
        page.locator("#playing").screenshot(path=str(OUT / "04g-now-playing.png"))
        # Music: Lidarr + Navidrome card, Navidrome in Now playing
        mu = page.locator("#music")
        expect(mu).to_contain_text("Kid A Mnesia Live")
        expect(mu).to_contain_text("Hail to the Thief")
        expect(mu.locator(".stat").filter(has_text="Tracks on disk")).to_contain_text("91%")
        check(mu.locator(".album-grid .pcard").count() == 4, "Music card shows Navidrome's newest albums")
        mu.get_by_role("button", name="Search for missing albums").click()
        expect(page.locator(".toast").filter(has_text="Lidarr is looking for missing albums")).to_be_visible()
        page.wait_for_timeout(300)
        mu.screenshot(path=str(OUT / "04h-music.png"))
        nd = page.locator("#playing .np-row.music")
        expect(nd).to_contain_text("Weird Fishes/Arpeggi")
        expect(nd.locator(".np-meta")).to_contain_text("FLAC 920 kbps")
        # Homelab cards: servers, uptime, ad blocking, photos
        sv = page.locator("#servers")
        expect(sv).to_contain_text("2 of 3 running")
        g = sv.locator(".guest").filter(has_text="old-test")
        g.get_by_role("button", name="Start").click()
        expect(g.get_by_role("button", name="Start old-test?")).to_be_visible()
        g.get_by_role("button", name="Start old-test?").click()
        expect(page.locator(".toast").filter(has_text="Starting old-test")).to_be_visible()
        expect(sv.locator(".guest").filter(has_text="old-test").get_by_role("button", name="Shut down")).to_be_visible(timeout=10000)
        up = page.locator("#uptime")
        expect(up.locator(".mon").first).to_contain_text("NAS")
        expect(page.locator("#uptime-sum")).to_have_text("1 down")
        expect(up).to_contain_text("Home Assistant (9 d)")
        ab = page.locator("#adblock")
        expect(ab).to_contain_text("52,210")
        ab.get_by_role("button", name="Pause for 5 min").click()
        expect(page.locator(".toast").filter(has_text="paused for 5 min")).to_be_visible()
        expect(ab.get_by_role("button", name="Turn blocking back on")).to_be_visible()
        expect(ab).to_contain_text("Paused · back in 5 min")
        ab.get_by_role("button", name="Turn blocking back on").click()
        expect(ab.get_by_role("button", name="Pause for 5 min")).to_be_visible()
        ph = page.locator("#photos")
        expect(ph).to_contain_text("48,213")
        expect(ph).to_contain_text("Thumbnails")
        check(ph.locator(".thumbs img").count() == 8, "Photos card shows the 8 latest uploads")
        expect(sv.locator(".guest").filter(has_text="signalbox").get_by_role("link", name="signalbox console in Proxmox")).to_have_attribute("href", re.compile(r"/\?console=lxc&xtermjs=1&vmid=110&vmname=signalbox&node=pve"))
        expect(sv.locator(".guest").filter(has_text="homeassistant").get_by_role("link", name="Console")).to_have_attribute("href", re.compile(r"console=kvm&novnc=1"))
        check(sv.locator(".guest").filter(has_text="homeassistant").get_by_role("button", name="Terminal").count() == 0, "VMs keep Proxmox's own console only")
        expect(sv.locator(".node").get_by_role("link", name="pve shell in Proxmox")).to_have_attribute("href", re.compile(r"console=shell"))
        # The terminal inside SignalBox: an LXC console, typed into for real
        sv.locator(".guest").filter(has_text="signalbox").get_by_role("button", name="Terminal").click()
        dlg = page.locator("dialog.term-sheet")
        expect(dlg).to_be_visible()
        expect(dlg.locator(".term-state")).to_have_text("Connected", timeout=10000)
        tv = dlg.locator(".term-view")
        expect(tv).to_contain_text("root@signalbox:~#")
        check(dlg.locator(".term-row span").filter(has_text="Welcome to the pretend container").count() >= 1, "colours arrive as styled text")
        page.keyboard.type("ls")
        page.keyboard.press("Enter")
        expect(tv).to_contain_text("notes.txt")
        page.keyboard.press("Escape")
        check(dlg.is_visible(), "Escape goes to the shell, not the dialog")
        page.keyboard.type("uptime")
        page.keyboard.press("Backspace")
        page.keyboard.press("Enter")
        expect(tv).to_contain_text("uptim: pretend output")
        page.wait_for_timeout(300)
        dlg.screenshot(path=str(OUT / "04r-terminal.png"))
        dlg.get_by_role("button", name="Close terminal").click()
        expect(dlg).to_have_count(0)
        # The emulator itself: cursor moves, erasing, colours, scroll regions, the other screen, line drawing, wide letters
        res = page.evaluate("""async () => {
          const { Terminal } = await import('/term.js');
          const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:200px';
          document.body.append(box);
          const sent = [];
          const t = new Terminal(box, { onData: (d) => sent.push(d) });
          t.resize(20, 5);
          const out = {};
          t.write('hello\\r\\nworld\\x1b[1;3Hy\\x1b[2;1H\\x1b[K\\x1b[31mred\\x1b[0m');
          out.basic = t.text();
          t.write('\\x1b[2J\\x1b[H\\x1b(0lqqk\\x1b(B\\r\\n\\u4f60\\u597dx\\x1b[6n');
          out.lines = t.text(); out.cpr = sent.join('|');
          t.write('\\x1b[?1049h\\x1b[Halt screen\\x1b[?1049l');
          out.afterAlt = t.text();
          t.write('\\x1b[2J\\x1b[H1\\r\\n2\\r\\n3\\r\\n4\\r\\n5\\x1b[2;4r\\x1b[4;1H\\n\\x1b[r');
          out.region = t.text();
          t.write('\\x1b[2J\\x1b[H' + 'abcdefghijklmnopqrstuvwxyz');
          out.wrap = t.text();
          t.write('\\x1b[2J\\x1b[Habcdef\\x1b[1;3H\\x1b[2P\\x1b[1;2H\\x1b[1@');
          out.edit = t.text();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          box.remove();
          return out;
        }""")
        check(res["basic"].split("\n")[:2] == ["heylo", "red"], f"cursor moves and erase: {res['basic']!r}")
        check(res["lines"].split("\n")[:2] == ["┌──┐", "你好x"], f"line drawing and wide letters: {res['lines'].split(chr(10))[:2]!r}")
        check(res["cpr"] == "\x1b[2;6R", f"cursor position report: {res['cpr']!r}")
        check(res["afterAlt"] == res["lines"], "leaving the other screen brings the shell back")
        check(res["region"].split("\n") == ["1", "3", "4", "", "5"], f"scroll region: {res['region']!r}")
        check(res["wrap"].split("\n")[:2] == ["abcdefghijklmnopqrst", "uvwxyz"], "long lines wrap")
        check(res["edit"].split("\n")[0] == "a bef", f"insert and delete characters: {res['edit']!r}")
        # Home Assistant
        hm = page.locator("#home")
        expect(hm).to_contain_text("Lights · 1 on")
        hm.locator(".ha-light").filter(has_text="Porch").click()
        expect(hm).to_contain_text("Lights · 2 on")
        fd = hm.locator(".li").filter(has_text="Front door")
        fd.get_by_role("button", name="Unlock").click()
        fd.get_by_role("button", name="Unlock Front door?").click()
        expect(hm.locator(".li").filter(has_text="Front door")).to_contain_text("Unlocked")
        hm.get_by_role("button", name="Warmer").click()
        expect(hm.locator(".ha-temp")).to_have_text("71°")
        expect(hm.locator(".ha-cam img")).to_have_count(1)
        # Containers
        ct = page.locator("#containers")
        expect(page.locator("#containers-sum")).to_contain_text("1 unhealthy")
        expect(ct.locator(".ct").first).to_contain_text("sonarr")
        ct.locator("summary").filter(has_text="nas").click()  # second host starts closed
        expect(ct).to_contain_text("immich_server")
        # Speed + documents
        sp = page.locator("#speed")
        expect(sp.locator(".stat").first).to_contain_text("900")
        sp.get_by_role("button", name="Run a test").click()
        expect(page.locator(".toast").filter(has_text="Speed test started")).to_be_visible()
        dc = page.locator("#documents")
        expect(dc).to_contain_text("Electric bill December")
        check(dc.locator(".doc-thumbs img").count() == 3, "Documents card shows the latest thumbnails")
        page.wait_for_timeout(800)
        page.evaluate("document.querySelectorAll('.toast').forEach((t) => t.remove())")
        for key, f in [("servers", "04j-servers"), ("uptime", "04k-uptime"), ("adblock", "04l-adblock"), ("photos", "04m-photos"), ("home", "04n-home"), ("containers", "04o-containers"), ("speed", "04p-speed"), ("documents", "04q-documents")]:
            page.locator("#" + key).screenshot(path=str(OUT / f"{f}.png"))
        # The Downloads page lists every client, each with its logo and NZB/TOR tag
        page.goto(base + "/#/downloads")
        for name in ["The.Bear.S04E02.1080p.WEB.h264", "Linux.Mint.22.iso", "Ubuntu 24.04 Desktop"]:
            expect(page.get_by_text(name, exact=True).first).to_be_visible()
        expect(page.locator(".pp-row").filter(has_text="Conclave.2024.1080p.BluRay.x264")).to_contain_text("Unpacking · 45%")
        expect(page.locator(".pp-row").filter(has_text="Other.Show.S01")).to_contain_text("Sonarr · Importing")
        expect(page.locator(".pp-row").filter(has_text="In Rainbows")).to_contain_text("Lidarr · Importing")
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT / "04i-downloads-all-clients.png"), full_page=True)
        # Deluge has only a password
        page.goto(base + "/#/settings/services?open=deluge")
        expect(page.get_by_label("Deluge password")).to_be_visible()
        check(page.get_by_label("Deluge username").count() == 0, "Deluge asks for a password only")
        # Proxmox: the optional console sign-in for terminals is tested along with the token
        page.goto(base + "/#/settings/services?open=proxmox")
        page.get_by_label("Proxmox VE console user").fill("root@pam")
        page.get_by_label("Proxmox VE console password").fill("pve-root-pass")
        page.locator("details.svc[open]").get_by_role("button", name="Test").click()
        expect(page.locator("details.svc[open]")).to_contain_text("Console sign-in works for root@pam")
        page.goto(base + "/#/movie/6")
        expect(page.locator(".subs-chips")).to_contain_text("Missing: ES")
        page.get_by_role("button", name="More actions").click()
        page.get_by_role("menuitem", name="Find subtitles").click()
        expect(page.locator(".toast").filter(has_text="Bazarr looked for missing subtitles")).to_be_visible()
        page.screenshot(path=str(OUT / "04e-movie-subtitles.png"))
        page.goto(base + "/#/show/10/season/4")
        expect(page.locator('.erow[data-ep="2"]')).to_contain_text("No ES subs")

        page.goto(base + "/#/requests")
        expect(page.get_by_role("heading", name="Waiting for your OK")).to_be_visible()
        expect(page.locator(".li").filter(has_text="Dune: Part Two")).to_be_visible()
        page.wait_for_timeout(500)
        page.screenshot(path=str(OUT / "05-requests.png"), full_page=True)
        row = page.locator(".li").filter(has_text="Dune: Part Two")
        row.get_by_role("button", name="Approve").click()
        expect(page.locator(".toast").filter(has_text="Approved Dune")).to_be_visible()
        expect(page.locator(".li").filter(has_text="Dune: Part Two")).to_have_count(0)
        # Seerr and Pulsarr requests sit next to SignalBox's own, with their logo, and can be decided here
        seerr_row = page.locator(".li").filter(has_text="The Wild Robot")
        expect(seerr_row.locator(".src-chip")).to_contain_text("Seerr")
        expect(page.locator(".li").filter(has_text="Anora").locator(".src-chip")).to_contain_text("Pulsarr")
        expect(page.locator(".mi").filter(has_text="Grandpa Joe").first).to_be_visible()
        seerr_row.get_by_role("button", name="Approve").click()
        expect(page.locator(".toast").filter(has_text="Approved The Wild Robot")).to_contain_text("Seerr sends it to Radarr")
        expect(page.locator(".li").filter(has_text="The Wild Robot")).to_have_count(0)
        row = page.locator(".li").filter(has_text="Only Murders")
        row.get_by_role("button", name="Deny").click()
        row.get_by_label("Reason for denying").fill("We already have it on Hulu")
        row.get_by_role("button", name="Deny it").click()
        expect(page.locator(".li").filter(has_text="Only Murders")).to_have_count(0)
        row = page.locator(".li").filter(has_text="Anora")
        row.get_by_role("button", name="Deny").click()
        row.get_by_role("button", name="Deny it").click()
        expect(page.get_by_text("All caught up", exact=True)).to_be_visible()

        page.goto(base + "/#/downloads")
        expect(page.get_by_role("img", name="qBittorrent").first).to_be_visible()
        expect(page.locator(".pp-card .pp-row")).to_have_count(5)  # SABnzbd x2, qBittorrent, NZBGet, Lidarr importing
        expect(page.locator(".pp-card .pp-row").filter(has_text="Moving.Movie")).to_contain_text("Moving")
        hist = page.locator("section.hist")
        expect(hist.locator(".hist-row")).to_have_count(8)  # SABnzbd, qBittorrent, NZBGet x2, Transmission, Deluge
        expect(hist.locator(".hist-row").first).to_contain_text("The.Bear.S04E03")
        expect(hist.locator(".hist-totals")).to_contain_text("This month")
        page.screenshot(path=str(OUT / "06-downloads.png"), full_page=True)
        hist.get_by_role("button", name="Failed").click()
        expect(hist.locator(".hist-row")).to_have_count(2)
        expect(hist.locator(".hist-row").filter(has_text="Repair failed")).to_have_count(2)
        expect(hist.locator(".hist-row").filter(has_text="Broken.Upload.2024")).to_contain_text("Repair failed")

        # A remote address: used for Open links away from home
        page.goto(base + "/#/settings/services?open=radarr")
        rd = page.locator("details.svc").first
        rd.get_by_label("Radarr remote address").fill("radarr.example.com")
        rd.get_by_role("button", name="Save changes").click()
        expect(rd.locator(".msg.ok")).to_contain_text("Connected")
        expect(rd.get_by_label("Radarr remote address")).to_have_value("http://radarr.example.com")
        expect(rd.get_by_role("link", name="away ↗")).to_have_attribute("href", "http://radarr.example.com")
        page.goto(base + "/#/movie/2")
        page.get_by_role("button", name="More actions").click()
        check(page.get_by_role("menuitem", name="Open in Radarr ↗").get_attribute("href").startswith("http://127.0.0.1:"), "at home, Open in Radarr uses the LAN address")
        page.keyboard.press("Escape")

        # Delete files: pick, see the size, confirm twice
        page.get_by_role("button", name="More actions").click()
        page.get_by_role("menuitem", name="Delete files…").click()
        dlg = page.locator("dialog.del")
        expect(dlg.get_by_text("Delete the file, keep the movie")).to_be_visible()
        go = dlg.locator("button[type=submit]")
        expect(go).to_contain_text("Delete ·")
        go.click()
        expect(go).to_contain_text("Yes, delete")
        page.screenshot(path=str(OUT / "06b-delete-files.png"))
        go.click()
        expect(page.locator(".toast").filter(has_text="Deleted the file for Paddington")).to_be_visible()

        page.goto(base + "/#/settings/services")
        expect(page.get_by_role("heading", name="Settings")).to_be_visible()
        page.locator("details.svc").nth(2).locator("summary").click()
        page.screenshot(path=str(OUT / "07-settings-services.png"), full_page=True)
        page.goto(base + "/#/settings/people")
        expect(page.get_by_text("@mom")).to_be_visible()
        expect(page.get_by_label("Mom's Plex watchlist")).to_contain_text("Match by name (Mom)")
        expect(page.get_by_label("Mom's Jellyfin watchlist")).to_be_visible()
        # The admin's own Plex watchlist on My list: a title not in Sonarr yet can be fetched from there
        page.goto(base + "/#/list")
        expect(page.locator(".sync-note")).to_contain_text("Plex watchlist (Tanner)")
        plur = page.locator(".mi").filter(has_text="Pluribus")
        expect(plur.locator(".src-chip")).to_contain_text("Plex")
        expect(plur).to_contain_text("Not requested")
        page.screenshot(path=str(OUT / "08b-my-list-synced.png"), full_page=True)
        plur.get_by_role("button", name="Get it").click()
        expect(page.locator(".toast").filter(has_text="Added Pluribus")).to_be_visible()
        expect(page.locator(".mi").filter(has_text="Pluribus").get_by_role("button", name="Remove")).to_be_visible()
        page.goto(base + "/#/settings/people")
        expect(page.get_by_text("@mom")).to_be_visible()
        page.screenshot(path=str(OUT / "08-settings-people.png"), full_page=True)
        page.goto(base + "/#/settings/requests")
        expect(page.get_by_role("heading", name="Movies → Radarr")).to_be_visible()
        page.screenshot(path=str(OUT / "09-settings-requests.png"), full_page=True)
        check(not errs, f"admin pages: no errors {errs}")
        ctx.close()

        # ---------- Away from home: the same server under a public name ----------
        away = pw.chromium.launch(args=["--host-resolver-rules=MAP signalbox.example.test 127.0.0.1", "--no-proxy-server"])
        actx = tmdb_stub(away.new_context(viewport={"width": 1280, "height": 900}))
        ap = actx.new_page()
        ap.goto(base.replace("127.0.0.1", "signalbox.example.test"))
        ap.fill("#user", "tanner")
        ap.fill("#pw", "correct-horse-battery")
        ap.get_by_role("button", name="Sign in").click()
        expect(ap.get_by_role("heading", name="Now playing")).to_be_visible()
        expect(ap.locator(".svc-tile").filter(has_text="Radarr").locator(".svc-open")).to_have_attribute("href", "http://radarr.example.com")
        expect(ap.locator(".svc-tile").filter(has_text="Sonarr").locator(".svc-open")).to_have_attribute("href", re.compile(r"^http://127\.0\.0\.1:"))
        ap.goto(base.replace("127.0.0.1", "signalbox.example.test") + "/#/movie/2")
        ap.get_by_role("button", name="More actions").click()
        expect(ap.get_by_role("menuitem", name="Open in Radarr ↗")).to_have_attribute("href", "http://radarr.example.com/movie/516729")
        away.close()

        # ---------- Mom on a phone ----------
        ctx = tmdb_stub(b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True))
        page = ctx.new_page()
        errs = watch(page, "member")
        page.goto(base)
        page.fill("#user", "mom")
        page.fill("#pw", "mom-password-1")
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("heading", name="My list")).to_be_visible()
        expect(page.locator(".li").filter(has_text="Conclave")).to_be_visible()
        check(page.get_by_role("link", name="Requests").count() == 0, "members don't see Requests")
        check(page.get_by_role("link", name="Settings").count() == 0, "members don't see Settings")
        page.wait_for_timeout(800)
        page.screenshot(path=str(OUT / "10-phone-dashboard.png"), full_page=True)
        no_sideways(page, "phone dashboard")

        page.goto(base + "/#/list")
        expect(page.locator(".mi").filter(has_text="Conclave")).to_contain_text("Downloading")
        expect(page.locator(".mi").filter(has_text="Only Murders")).to_contain_text("We already have it on Hulu")
        expect(page.locator(".mi").filter(has_text="Dune: Part Two")).to_contain_text("Searching")
        expect(page.locator(".mi").filter(has_text="The Bear")).to_contain_text("3 of 8 ready")
        page.screenshot(path=str(OUT / "11-phone-my-list.png"), full_page=True)
        no_sideways(page, "phone my list")

        page.fill("#find", "wild")
        expect(page.locator(".res").filter(has_text="The Wild Robot")).to_be_visible()
        page.locator(".res").filter(has_text="The Wild Robot").get_by_role("button", name="Add to my list").click()
        expect(page.locator(".toast").filter(has_text="Added The Wild Robot")).to_contain_text("Waiting for the admin")
        expect(page.locator(".mi").filter(has_text="The Wild Robot")).to_contain_text("Waiting for OK")
        page.screenshot(path=str(OUT / "12-phone-added.png"))
        no_sideways(page, "phone search")

        # Scan to link on a phone: signed out first, then straight to the TV and one Link button
        import urllib.request
        req = urllib.request.Request(base + "/api/tv/pair/start", data=b'{"deviceName":"Kitchen TV","model":"Roku Streaming Stick"}', headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        pair = json.loads(urllib.request.urlopen(req).read())
        ctx2 = tmdb_stub(b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True))
        p2 = ctx2.new_page()
        errs2 = watch(p2, "scan to link", allow=(404,))
        p2.goto(base + "/link?code=" + pair["code"])
        expect(p2.get_by_text("Sign in to link your TV.")).to_be_visible()
        p2.fill("#user", "mom")
        p2.fill("#pw", "mom-password-1")
        p2.get_by_role("button", name="Sign in").click()
        expect(p2.locator(".link-tv")).to_contain_text("Kitchen TV")
        check(p2.get_by_label("Shared TV").count() == 0, "members can't make a shared TV")
        p2.screenshot(path=str(OUT / "13-phone-link-tv.png"))
        no_sideways(p2, "phone link page")
        p2.get_by_role("button", name="Link", exact=True).click()
        expect(p2.get_by_role("heading", name="Linked")).to_be_visible()
        poll = urllib.request.Request(base + "/api/tv/pair/poll", data=json.dumps({"pairId": pair["pairId"], "poll": pair["poll"]}).encode(), headers={"Content-Type": "application/json", "X-SignalBox": "1"}, method="POST")
        check(json.loads(urllib.request.urlopen(poll).read())["status"] == "linked", "the TV picks up the link")
        # A code that's gone: say so and offer the box to type it
        p2.goto(base + "/link?code=ZZZ-ZZZ")
        expect(p2.get_by_role("alert")).to_contain_text("doesn't match a TV")
        expect(p2.get_by_label("Code shown on the TV")).to_be_visible()
        check(not errs2, f"scan to link: no errors {errs2}")
        ctx2.close()

        check(not errs, f"member pages: no errors {errs}")
        ctx.close()

        # ---------- Tanner on a phone: the whole admin dashboard fits, and the terminal has its key bar ----------
        ctx3 = tmdb_stub(b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True))
        p3 = ctx3.new_page()
        errs3 = watch(p3, "admin phone")
        p3.goto(base)
        p3.fill("#user", "tanner")
        p3.fill("#pw", "correct-horse-battery")
        p3.get_by_role("button", name="Sign in").click()
        expect(p3.locator("#servers .node")).to_be_visible()
        p3.wait_for_timeout(1200)
        no_sideways(p3, "phone admin dashboard")
        sb = p3.locator("#servers .node").get_by_role("button", name="Shell")
        sb.evaluate("b => b.scrollIntoView({ block: 'center' })")
        sb.click()
        tdlg = p3.locator("dialog.term-sheet")
        expect(tdlg.locator(".term-state")).to_have_text("Connected", timeout=10000)
        expect(tdlg.locator(".term-keys")).to_be_visible()
        tdlg.get_by_role("button", name="Ctrl").click()
        expect(tdlg.get_by_role("button", name="Ctrl")).to_have_class(re.compile(r"\bon\b"))
        p3.keyboard.type("c")
        expect(tdlg.get_by_role("button", name="Ctrl")).not_to_have_class(re.compile(r"\bon\b"))
        p3.keyboard.type("df -h")
        tdlg.get_by_role("button", name="Tab").click()
        p3.keyboard.press("Enter")
        expect(tdlg.locator(".term-view")).to_contain_text("df: pretend output")
        p3.wait_for_timeout(300)
        p3.screenshot(path=str(OUT / "14-phone-terminal.png"))
        check(not errs3, f"admin phone: no errors {errs3}")
        ctx3.close()
        b.close()
finally:
    for p in procs:
        p.terminate()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
