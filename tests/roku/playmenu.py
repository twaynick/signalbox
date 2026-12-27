"""The settings on a Roku while something plays: quality, audio, subtitles, and the button on the pause screen.

Run:  python3 tests/roku/playmenu.py        (see drive.py for what it needs)
The simulator doesn't draw text subtitles or list a file's audio tracks, so the server sends the other track here.
"""
import os
import re
import sys

os.environ['SB_MOCK_HD'] = '1'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from drive import TV  # noqa: E402

failures = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what, flush=True)
    if not cond:
        failures.append(what)


tv = TV()
plans = []


def until(fn, what, s=20):
    for _ in range(int(s * 5)):
        if fn():
            check(True, what)
            return True
        tv.wait(0.2)
    check(False, f'{what} {at()} {plans[-2:]}')
    return False


def at():
    return tv.pg.evaluate("() => { const v = document.querySelector('#player'); return [v.currentTime, v.paused]; }")


def playing(q=''):
    return lambda: plans and q in plans[-1] and at()[0] > 0.5 and not at()[1]


try:
    tv.pg.on('request', lambda r: plans.append(r.url.split('?')[1]) if '/api/tv/play/movie/6' in r.url else None)
    tv.wait(12)
    tv.key('back', wait=2)  # the welcome
    tv.pg.evaluate("() => brs.sendInput({ contentId: '6', mediaType: 'movie' })")
    if not until(playing(), 'it plays', 12):
        tv.shot('playmenu-start')
        tv.key('select', wait=2)
        until(playing(), 'it plays from its page', 12)
    tv.key('down', wait=1.5)
    tv.shot('playmenu')
    check(not at()[1], 'the video goes on under the settings')
    tv.key('select', wait=1.5)
    tv.shot('playmenu-quality')
    tv.key('back', wait=1.2)
    tv.shot('playmenu-back')
    tv.key('select', wait=1.2)
    was = at()[0]
    n = len(plans)
    tv.key('down', n=2, wait=0.5)
    tv.key('select', wait=1)
    until(lambda: len(plans) > n and 'height=480' in plans[-1], '480p is asked for')
    until(lambda: any('hls/' in r for r in tv.reqs[-12:]) and at()[0] > was - 1 and not at()[1], 'and goes on from the same place')
    tv.wait(2)
    tv.shot('playmenu-480')
    # Audio: the second line
    tv.key('down', wait=1.5)
    tv.shot('playmenu-now-480')
    tv.key('down', wait=0.6)
    tv.key('select', wait=1.2)
    tv.shot('playmenu-audio')
    tv.key('down', wait=0.5)
    tv.key('select', wait=1)
    until(lambda: 'audio=1' in plans[-1], 'the other audio track is asked for')
    until(lambda: any('hls/' in r and 'audio=1' in r for r in tv.reqs) and at()[0] > 0.5 and not at()[1], 'and it plays')
    # Subtitles: the third
    tv.key('down', wait=1.5)
    tv.key('down', n=2, wait=0.5)
    tv.key('select', wait=1.2)
    tv.shot('playmenu-subs')
    tv.key('down', wait=0.5)
    tv.key('select', wait=1)
    tv.key('down', wait=1.5)
    tv.shot('playmenu-subs-on')
    tv.key('down', n=3, wait=0.5)
    tv.key('select', wait=1.2)
    tv.shot('playmenu-timing')
    n = len(plans)
    tv.key('down', wait=0.5)
    tv.key('select', wait=1)
    until(lambda: len(plans) > n, 'another timing loads the subtitles again')
    until(lambda: at()[0] > 0.5 and not at()[1], 'and the video goes on')
    tv.key('play', wait=1.5)
    check(at()[1], 'the remote works the video again')
    tv.shot('playmenu-paused')
    tv.key('play', wait=1)
    tv.key('back', wait=2.5)
    check(not tv.errors(), f'no errors {tv.errors()[-5:]}')
finally:
    tv.close()
print(f'\n{len(failures)} failures')
sys.exit(1 if failures else 0)
