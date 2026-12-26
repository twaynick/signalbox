"""Watching together with a Roku: the app in the simulator (Mom) and a browser (Tanner), and how far apart they are.

Run:  python3 tests/roku/together.py        (see drive.py for what it needs)
A simulator's video isn't a Roku's: this checks the logic, not how quickly a real TV starts and stops.
"""
import json
import os
import sys

os.environ['SB_HARNESS_LOG'] = os.environ.get('SB_HARNESS_LOG', '')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from drive import TV  # noqa: E402

failures = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what, flush=True)
    if not cond:
        failures.append(what)


tv = TV('mom', 'mom-password-1')
web = tv.p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
a = web.new_page(viewport={'width': 1280, 'height': 800})
WEB = "() => { const v = document.querySelector('.watch video'); return { t: v ? v.currentTime : 0, paused: !v || v.paused, wall: Date.now(), ready: v ? v.readyState : 0 }; }"
ROKU = "() => { const v = document.querySelector('#player'); return { t: v.currentTime, paused: v.paused, muted: v.muted, wall: Date.now() }; }"


def gap():
    """How far the Roku is ahead of the browser, in seconds"""
    x, y = a.evaluate(WEB), tv.pg.evaluate(ROKU)
    return (y['t'] - x['t']) - (0 if x['paused'] else (y['wall'] - x['wall']) / 1000)


def until(fn, what, s=12):
    for _ in range(int(s * 10)):
        if fn():
            check(True, what)
            return
        tv.wait(0.1)
    check(False, what)


def seen(path):
    """How many answers the Roku has had from exactly this address"""
    return sum(r.split(' ', 1)[1].endswith(path) for r in tv.reqs)


def came(path, before, s=15):
    """Waits for the next answer from there, and for the app to draw it. Set waits are too short on a slow computer."""
    for _ in range(int(s * 10)):
        if seen(path) > before:
            break
        tv.wait(0.1)
    tv.wait(1.5)


def said():
    return a.locator('.tgwait').text_content() or ''


try:
    a.goto(tv.base)
    a.fill('#user', 'tanner')
    a.fill('#pw', 'correct-horse-battery')
    a.get_by_role('button', name='Sign in').click()
    tv.wait(8)
    code = a.evaluate("""async () => {
      const mom = (await (await fetch('/api/together')).json()).friends.find((f) => f.name === 'Mom').id;
      const r = await fetch('/api/together', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ kind: 'movie', id: 2, invite: [mom] }) });
      return (await r.json()).code;
    }""")
    a.goto(tv.base + '/#/watch/movie/2?together=' + code)
    until(lambda: a.evaluate(WEB)['ready'] >= 3, 'the browser is in')
    tv.key('back', wait=3)  # the welcome questions; then Home, with the invitation on it
    tv.shot('together-home')
    tv.key('select', wait=1)
    until(lambda: 'Living Room TV' in a.locator('.tgpanel').inner_text() and 'Loading' not in a.locator('.tgpanel').inner_text(), 'the Roku is in, and loaded', 15)
    tv.wait(0.6)
    tv.shot('together-waiting')
    check(tv.pg.evaluate(ROKU)['paused'], 'it waits')
    tv.key('select', wait=0.1)
    until(lambda: not a.evaluate(WEB)['paused'] and not tv.pg.evaluate(ROKU)['paused'], 'OK on the Roku starts both', 5)
    gaps = []
    for _ in range(12):
        tv.wait(0.5)
        gaps.append(round(gap(), 2))
    print('     apart, every half second:', gaps)
    check(abs(gaps[-1]) < 0.4, f'in step ({gaps[-1]} s)')
    tv.shot('together-playing')
    a.keyboard.press('k')
    until(lambda: tv.pg.evaluate(ROKU)['paused'], 'a pause in the browser pauses the Roku', 3)
    tv.wait(1.5)
    check(abs(gap()) < 1, f'stopped at the same place ({gap():.2f} s)')
    tv.key('play', wait=0.1)
    until(lambda: not a.evaluate(WEB)['paused'], 'play on the Roku starts the browser', 4)
    tv.wait(1.5)
    # An answer from before the pause used to start the Roku again
    tv.pg.evaluate("() => { window.again = 0; document.querySelector('#player').addEventListener('play', () => window.again++); }")
    tv.key('play', wait=0.1)
    until(lambda: a.evaluate(WEB)['paused'], 'pause on the Roku pauses the browser', 9)
    until(lambda: 'Mom paused' in said(), 'and says who did it', 2)
    tv.wait(2)
    check(tv.pg.evaluate('() => window.again') == 0 and tv.pg.evaluate(ROKU)['paused'], 'and the Roku stays paused')
    a.keyboard.press('ArrowLeft')
    a.keyboard.press('ArrowLeft')
    tv.wait(1)
    until(lambda: a.evaluate(WEB)['t'] < 8 and abs(gap()) < 0.6, 'skipping back in the browser takes the Roku there too', 8)
    a.keyboard.press('k')
    until(lambda: not a.evaluate(WEB)['paused'] and not tv.pg.evaluate(ROKU)['paused'], 'and it goes on', 6)
    gaps = []
    for _ in range(16):
        tv.wait(0.5)
        gaps.append(round(gap(), 2))
    print('     apart, every half second:', gaps)
    check(abs(gaps[-1]) < 0.4 and not tv.pg.evaluate(ROKU)['muted'], f'in step, with sound ({gaps[-1]} s)')
    tv.key('back', wait=1)
    until(lambda: 'Mom left' in said(), 'Back leaves', 4)
    # Starting one from a movie's page on the Roku
    a.goto(tv.base + '/#/library')
    tv.wait(1)
    tv.key('down', wait=0.6)
    tv.key('right', wait=0.6)
    opened = seen('/cast')
    tv.key('select', wait=0)
    came('/cast', opened)
    tv.key('right', n=4, wait=0.5)
    # Twice, like somebody would when it takes a moment. That used to leave a second list on the screen for good.
    asked = seen('tv/together')
    tv.key('select', n=2, wait=0.3)
    came('tv/together', asked)
    tv.wait(2)
    check(seen('tv/together') == asked + 1, 'OK twice gets one list')
    tv.shot('together-who')
    made = seen('tv/together')
    tv.key('select', wait=0)
    came('tv/together', made)
    tv.wait(3)
    tv.shot('together-asked')
    a.reload()
    until(lambda: 'Mom' in a.locator('.tgstrip').inner_text(), 'asking from the Roku shows up for the other person', 6)
    check(not tv.errors(), f'no errors {tv.errors()[-5:]}')
finally:
    web.close()
    tv.close()
print(f'\n{len(failures)} failures')
sys.exit(1 if failures else 0)
