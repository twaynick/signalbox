"""Trailers behind the page on a Roku: a movie's starts after a few seconds, a show's only from its Trailer button.

Run:  python3 tests/roku/trailers.py        (see drive.py for what it needs)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from drive import TV  # noqa: E402

failures = []


def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what, flush=True)
    if not cond:
        failures.append(what)


def trailer_asks(tv):
    return [r for r in tv.reqs if 'play/extra' in r or 'tv/trailer/' in r or 'stream/yt' in r or 'stream/extra' in r]


tv = TV()
try:
    tv.wait(12)
    tv.key('back', wait=2)  # the welcome
    tv.reqs.clear()
    tv.pg.evaluate("() => brs.sendInput({ contentId: '10', mediaType: 'series' })")
    tv.wait(12)
    tv.shot('trailers-show')
    check(any('tv/show/10/extras' in r for r in tv.reqs), 'the show page is open')
    check(not trailer_asks(tv), f'no trailer starts or gets fetched on a show {trailer_asks(tv)}')
    tv.key('right', n=4)
    tv.key('select', wait=6)
    tv.shot('trailers-show-button')
    check(any('tv/trailer/get/show/10' in r for r in tv.reqs), f'its Trailer button still gets it {trailer_asks(tv)}')
    tv.key('back', wait=2)
    tv.pg.evaluate("() => brs.sendInput({ contentId: '2', mediaType: 'movie' })")
    tv.wait(5)  # a movie link plays the movie; Back goes Home, where it's also first under Recently added movies
    tv.key('back', wait=2)
    tv.key('down', wait=1)
    tv.reqs.clear()
    tv.key('select', wait=1)
    tv.wait(9)
    tv.shot('trailers-movie')
    check(any('play/extra/m2-' in r and 'thumb' not in r for r in tv.reqs), f'a movie still plays its trailer {trailer_asks(tv)}')
    check(not tv.errors(), f'no errors {tv.errors()[-5:]}')
finally:
    tv.close()
print(f'\n{len(failures)} failures')
sys.exit(1 if failures else 0)
