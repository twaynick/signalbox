"""Fast-forward previews on a Roku: the first time something plays there are none, and nothing about the video
changes while it plays. The next episode has them from the start.

Run:  python3 tests/roku/previews.py        (see drive.py for what it needs)
Takes a minute. The simulator draws the time bar but no preview pictures, so this checks what the app asks for.
"""
import os
import re
import sys

os.environ['SB_MOCK_LONG'] = '1'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from drive import TV  # noqa: E402

failures = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what, flush=True)
    if not cond:
        failures.append(what)


tv = TV()
plans = {}
asked = []


def seen(r):
    m = re.search(r'/api/tv/play/episode/(\d+)\?', r.url)
    if m:
        plans[m.group(1)] = r.json()
    if '/api/tv/previews/' in r.url:
        asked.append(r.json())


def at():
    return tv.pg.evaluate("() => { const v = document.querySelector('#player'); return [v.currentTime, v.paused]; }")


def play(ep):
    tv.pg.evaluate("(id) => brs.sendInput({ contentId: id, mediaType: 'episode' })", ep)
    for _ in range(60):
        tv.wait(0.2)
        if ep in plans and at()[0] > 0.5 and not at()[1]:
            return
    check(False, f'episode {ep} plays')


try:
    tv.pg.on('response', seen)
    tv.wait(12)
    tv.key('back', wait=2)  # the welcome
    play('403')
    check(plans['403']['previews'] is None, 'a first play starts without previews')
    t = at()[0]
    tv.wait(14)
    check(at()[0] - t > 11 and not at()[1], f'and the video keeps playing {t} > {at()}')
    tv.key('fwd', wait=1.2)
    tv.key('fwd', wait=1)
    tv.shot('previews-bar')
    tv.key('play', wait=2)
    tv.wait(10)
    check(not asked, 'the TV leaves the previews alone while it plays')
    play('404')
    check(plans['404']['previews'] == '/api/play/episode/404/bif', 'the next episode has them from the start')
    check(not tv.errors(), f'no errors {tv.errors()[-5:]}')
finally:
    tv.close()
print(f'\n{len(failures)} failures')
sys.exit(1 if failures else 0)
