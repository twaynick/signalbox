"""The end of an episode on a Roku: the Up next card, and OK on it.

Run:  python3 tests/roku/upnext.py        (see drive.py for what it needs)
Takes a minute. The episodes have credits from 1:50 and a logo from 2:30 to 2:46 (tests/media.js, SB_MOCK_LONG).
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


def plans():
    return [m.group(1) for r in tv.reqs for m in [re.search(r'tv/play/episode/(\d+)\?', r)] if m]


def until(fn, what, s=12):
    for _ in range(int(s * 5)):
        if fn():
            check(True, what)
            return True
        tv.wait(0.2)
    check(False, what)
    return False


def at():
    return tv.pg.evaluate("() => { const v = document.querySelector('#player'); return [v.currentTime, v.paused]; }")


def jump(t):
    tv.pg.evaluate("(t) => { document.querySelector('#player').currentTime = t; }", t)


def play(ep):
    tv.reqs.clear()
    tv.pg.evaluate("(id) => brs.sendInput({ contentId: id, mediaType: 'episode' })", ep)
    until(lambda: ep in plans(), f'episode {ep} is asked for')
    until(lambda: at()[0] > 0.5 and not at()[1], f'episode {ep} plays')


try:
    tv.wait(12)
    tv.key('back', wait=2)  # the welcome
    play('403')
    tv.wait(33)  # the server is still looking for the credits when it starts; the player asks again after half a minute
    jump(106)
    tv.wait(2)
    tv.shot('upnext-before')
    tv.wait(5)
    tv.shot('upnext-credits')
    tv.key('select', wait=0.4)
    until(lambda: '404' in plans(), 'credits: OK on the card asks for the next episode', 4)  # by itself takes 9 more seconds
    until(lambda: 0 < at()[0] < 30 and not at()[1], 'and it plays from the start', 8)
    # Back on the card keeps the credits going
    play('403')
    jump(108)
    tv.wait(5)
    tv.key('back', wait=1)
    tv.wait(14)
    check('404' not in plans() and not at()[1], f'Back on the card keeps this one playing {at()}')
    tv.shot('upnext-dismissed')
    check(not tv.errors(), f'no errors {tv.errors()[-5:]}')
finally:
    tv.close()
print(f'\n{len(failures)} failures')
sys.exit(1 if failures else 0)
