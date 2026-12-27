"""Rates a show in the Roku app (simulator) and looks for Picked for you on Home. Run: python3 tests/roku/ratings.py"""
import sys
from drive import TV

tv = TV()
bad = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        bad.append(what)


try:
    # Something liked before, so Home has the row
    _, ck = tv._call('/api/login', {'username': 'tanner', 'password': 'correct-horse-battery'})
    tv._call('/api/library/movie/5/rate', {'stars': 5}, ck.split(';')[0])
    tv.wait(9)
    tv.key('back', wait=4)  # skips the first-run questions
    tv.pg.evaluate("()=>brs.sendInput({contentId:'10',mediaType:'series'})")
    tv.wait(7)
    tv.shot('rate-0')
    for _ in range(int(sys.argv[1]) if len(sys.argv) > 1 else 5):
        tv.key('right', wait=0.8)
    tv.shot('rate-1')
    tv.key('select', wait=1.5)
    tv.key('right', wait=0.8)
    tv.key('right', wait=0.8)
    tv.shot('rate-2')
    tv.key('select', wait=2)
    tv.shot('rate-3')
    check(any(r.startswith('200 tv/show/10/rate') for r in tv.reqs), 'the rating was saved')
    tv.key('back', wait=4)
    tv.key('down', n=int(sys.argv[2]) if len(sys.argv) > 2 else 4, wait=1.5)
    tv.wait(2)
    tv.shot('rate-4')
    print(tv.errors()[:6])
finally:
    tv.close()
sys.exit(1 if bad else 0)
