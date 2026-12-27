"""The sleep timer on a Roku: picking a time with Down, the time running out, and "after this episode".

Run:  python3 tests/roku/sleep.py        (see drive.py for what it needs)
A minute on the timer lasts 2 seconds here, so 15 minutes are 30 seconds.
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


tv = TV(edits={'components/screens/sleep.brs': [('x.min * 60', 'x.min * 2')]})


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
    play('402')
    tv.key('down', wait=1.5)
    tv.shot('sleep-picker')
    check(not at()[1], 'the video goes on while the list is up')
    tv.key('select', wait=1)  # 15 minutes
    tv.shot('sleep-set')
    tv.key('down', wait=1.5)
    tv.shot('sleep-picker-on')
    tv.key('back', wait=1)
    until(lambda: at()[1], 'it pauses when the time is up', 40)
    tv.wait(1.5)
    tv.shot('sleep-paused')
    tv.key('select', wait=2)
    check(not at()[1], 'OK keeps watching')
    tv.shot('sleep-awake')
    tv.key('play', wait=1.5)
    check(at()[1], 'and the remote works the video again')
    tv.key('play', wait=1.5)
    check(not at()[1], 'on and off')
    # The time carries on into the next episode
    tv.key('down', wait=1.5)
    tv.key('select', wait=1)
    jump(150)
    until(lambda: '403' in plans(), 'the next episode starts by itself', 25)
    until(lambda: 1 < at()[0] < 60 and not at()[1], 'and plays', 10)
    until(lambda: at()[1], 'and the timer stops that one', 30)
    tv.key('select', wait=2)
    # After this episode
    tv.key('down', wait=1.5)
    tv.key('up', wait=0.5)
    tv.key('down', n=5, wait=0.4)
    tv.shot('sleep-after-this')
    tv.key('select', wait=1)
    jump(140)
    tv.wait(10)
    tv.shot('sleep-no-upnext')
    until(lambda: at()[0] > 160 or at()[0] == 0, 'it plays to the end', 25)
    tv.wait(12)
    check('404' not in plans(), f'and nothing plays after it {plans()}')
    tv.shot('sleep-ended')
    tv.key('select', wait=1)
    until(lambda: '404' in plans(), 'OK plays the next one')
    until(lambda: 0.5 < at()[0] < 30 and not at()[1], 'and it runs')
    tv.key('back', wait=3)
    tv.shot('sleep-left')
    check(not tv.errors(), f'no errors {tv.errors()[-5:]}')
finally:
    tv.close()
print(f'\n{len(failures)} failures')
sys.exit(1 if failures else 0)
