sub init()
  m.top.FindNode("name").font = fnt("semibold", 40)
  m.top.FindNode("when").font = fnt("mono", 26)
  m.top.FindNode("hint").font = fnt("mono", 24)
  m.top.FindNode("wait").font = fnt("regular", 30)
  ' Pictures wait in here at opacity 0, already loaded, so moving to one only has to show it
  m.smalls = makeSlots("smalls", 5, 480, 270)
  m.fulls = makeSlots("fulls", 3, 1920, 1080)
  m.dir = 1
  m.settle = m.top.FindNode("settle")
  m.settle.ObserveField("fire", "loadFull")
  m.video = m.top.FindNode("video")
  m.video.ObserveField("state", "onVideo")
  m.chrome = m.top.FindNode("chrome")
  m.slide = m.top.FindNode("slide")
  m.slide.ObserveField("fire", "onSlide")
  m.hide = m.top.FindNode("hide")
  m.hide.ObserveField("fire", "onHide")
  m.playing = false
  m.info = false
  watchLoading(m.top.FindNode("wait"))
end sub

sub onTakeFocus()
  if m.items = invalid then
    m.items = m.top.args.items
    m.i = m.top.args.index
    if m.i = invalid or m.i < 0 then m.i = 0
    m.playing = m.top.args.slideshow = true
    ' A long list: where the rest of it is
    m.feed = orEmpty(m.top.args.feed)
    m.offset = 0
    m.total = m.items.Count()
    if m.feed <> "" then
      m.offset = m.top.args.offset
      if m.top.args.total > m.total then m.total = m.top.args.total
    end if
    m.asking = false
    show()
    if not m.playing then showChrome()
  end if
  m.top.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
  m.slide.control = "stop"
  m.settle.control = "stop"
  m.hide.control = "stop"
  m.video.control = "stop"
end sub

sub show()
  if m.items = invalid or m.items.Count() = 0 then return
  x = m.items[m.i]
  m.slide.control = "stop"
  m.video.control = "stop"
  words()
  ' Immich photos: what it shows or where it was, asked for once the photo is on screen
  if x.info <> "" and x.told <> true and not m.playing then
    x.told = true
    apiCall("info:" + m.i.ToStr(), "GET", x.info)
  end if
  if m.feed <> "" and not m.asking and m.offset < m.total and m.i >= m.items.Count() - 6 then
    m.asking = true
    apiCall("more", "GET", m.feed + "limit=140&offset=" + m.offset.ToStr())
  end if
  if m.playing then
    m.top.FindNode("hint").text = "Slideshow  ·  Play/Pause to stop  ·  Back to leave"
  else
    m.top.FindNode("hint").text = "Left/right to move  ·  Play/Pause for a slideshow  ·  OK for details"
  end if
  showPicture()
  if x.v = true then
    c = CreateObject("roSGNode", "ContentNode")
    c.url = x.file
    c.streamFormat = "mp4"
    c.title = x.name
    m.video.content = c
    m.video.visible = true
    m.video.control = "play"
  else
    m.video.visible = false
    if m.playing then m.slide.control = "start"
  end if
end sub

sub words()
  x = m.items[m.i]
  m.top.FindNode("name").text = x.name
  line = whenText(x)
  if orEmpty(x.sub_) <> "" then line = line + "  ·  " + x.sub_
  n = m.items.Count()
  if m.total > n then n = m.total
  m.top.FindNode("when").text = line + "  ·  " + (m.i + 1).ToStr() + " of " + n.ToStr()
end sub

' ---------- Loading ahead ----------

function makeSlots(id as string, count as integer, w as integer, h as integer) as object
  slots = []
  for i = 1 to count
    p = m.top.FindNode(id).CreateChild("Poster")
    p.width = 1920
    p.height = 1080
    p.loadDisplayMode = "scaleToFit"
    p.loadWidth = w
    p.loadHeight = h
    p.opacity = 0
    p.ObserveField("loadStatus", "onLoaded")
    slots.Push(p)
  end for
  return slots
end function

function slotWith(slots as object, uri as string) as dynamic
  if uri = "" then return invalid
  for each p in slots
    if p.uri = uri then return p
  end for
  return invalid
end function

' Puts a picture in a slot that isn't holding one of `keep`, unless it's in one already
sub fetchInto(slots as object, uri as string, keep as object)
  if uri = "" or slotWith(slots, uri) <> invalid then return
  for each p in slots
    used = false
    for each k in keep
      if k <> "" and p.uri = k then used = true ' past either end there's nothing to keep
    end for
    if not used then
      p.opacity = 0
      p.uri = "" ' so its loadStatus isn't still the last picture's
      p.uri = uri
      return
    end if
  end for
end sub

' The address of the photo `d` places on ("" past the ends, and a video has no full picture)
function urlAt(d as integer, which as string) as string
  j = m.i + d
  if j < 0 or j >= m.items.Count() then return ""
  x = m.items[j]
  if which = "full" and x.v = true then return ""
  return orEmpty(x[which])
end function

sub showPicture()
  m.settle.control = "stop"
  paintPicture()
  small = urlAt(0, "thumb")
  keep = []
  for d = -2 to 2
    keep.Push(urlAt(d, "thumb"))
  end for
  ' This one last: a Roku starts with the picture it was asked for last
  for each d in [-2 * m.dir, 2 * m.dir, -m.dir, m.dir]
    fetchInto(m.smalls, urlAt(d, "thumb"), keep)
  end for
  fetchInto(m.smalls, small, keep)
  ' Holding the arrow down goes past photos quicker than they load, so the full one waits until they stop.
  ' Without a small copy to show meanwhile there's nothing to wait for.
  if slotWith(m.fulls, urlAt(0, "full")) <> invalid or small = "" or m.moved <> true then
    loadFull()
  else
    m.settle.control = "start"
  end if
end sub

' This photo first; once it's there, the next one the way they're going, then the one behind
sub loadFull()
  keep = [urlAt(0, "full"), urlAt(m.dir, "full"), urlAt(-m.dir, "full")]
  for each uri in keep
    if uri <> "" then
      fetchInto(m.fulls, uri, keep)
      p = slotWith(m.fulls, uri)
      if p <> invalid and p.loadStatus <> "ready" and p.loadStatus <> "failed" then exit for
    end if
  end for
  paintPicture()
end sub

' The best copy that's loaded: the full picture, or the small one
sub paintPicture()
  big = slotWith(m.fulls, urlAt(0, "full"))
  small = slotWith(m.smalls, urlAt(0, "thumb"))
  bigOn = big <> invalid and big.loadStatus = "ready"
  for each p in m.fulls
    if bigOn and p.isSameNode(big) then p.opacity = 1 else p.opacity = 0
  end for
  smallOn = not bigOn and small <> invalid and small.loadStatus = "ready"
  for each p in m.smalls
    if smallOn and p.isSameNode(small) then p.opacity = 1 else p.opacity = 0
  end for
  if m.items[m.i].v = true then return
  wait_ = m.top.FindNode("wait")
  failed = big <> invalid and big.loadStatus = "failed"
  if failed then wait_.text = "This photo couldn't be shown." else wait_.text = "Loading…"
  wait_.visible = not bigOn and (failed or not smallOn)
end sub

sub onLoaded(event as object)
  if m.items = invalid then return
  st = event.GetData()
  if st <> "ready" and st <> "failed" then return
  paintPicture()
  ' The current one is there: on to its neighbors
  big = slotWith(m.fulls, urlAt(0, "full"))
  if (big <> invalid and big.loadStatus <> "loading") or m.items[m.i].v = true then loadFull()
end sub

sub onVideo()
  st = m.video.state
  if st = "finished" and m.playing then go1(1)
  if st = "error" then
    m.top.FindNode("wait").text = "This TV can't play this video."
    m.top.FindNode("wait").visible = true
    if m.playing then m.slide.control = "start"
  end if
end sub

sub go1(d as integer)
  j = m.i + d
  if j >= m.items.Count() then
    if not m.playing then return
    j = 0
  end if
  if j < 0 then return
  m.i = j
  m.dir = d
  m.moved = true
  m.top.FindNode("wait").visible = false
  show()
end sub

sub onSlide()
  if m.playing then go1(1)
end sub

sub showChrome()
  m.chrome.visible = true
  m.hide.control = "stop"
  if not m.info then m.hide.control = "start"
end sub
sub onHide()
  if not m.info then m.chrome.visible = false
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "right" then
    go1(1)
    if not m.playing then showChrome()
    return true
  else if key = "left" then
    go1(-1)
    if not m.playing then showChrome()
    return true
  else if key = "play" then
    x = m.items[m.i]
    if x.v = true and not m.playing then
      if m.video.state = "playing" then m.video.control = "pause" else m.video.control = "resume"
      return true
    end if
    m.playing = not m.playing
    if m.playing then
      m.chrome.visible = false
      m.info = false
    else
      showChrome()
    end if
    show()
    return true
  else if key = "OK" then
    m.info = not m.info
    m.chrome.visible = m.info
    if not m.info then m.hide.control = "stop"
    return true
  else if key = "up" or key = "down" then
    showChrome()
    return true
  end if
  return false
end function

sub handleApi(id as string, r as object)
  if id = "more" then
    m.asking = false
    if not r.ok then
      m.total = m.items.Count()
      m.offset = m.total
      return
    end if
    was = m.offset
    if r.data.next <> invalid then m.offset = r.data.next else m.offset = m.offset + r.data.items.Count()
    for each x in r.data.items
      m.items.Push(photoOf(x))
    end for
    if m.offset <= was then m.total = m.items.Count()
  else if Left(id, 5) = "info:" then
    i = Mid(id, 6).ToInt()
    if i >= m.items.Count() then return
    x = m.items[i]
    if r.ok then
      x.name = orEmpty(r.data.title)
      x.sub_ = orEmpty(r.data["sub"])
      if i = m.i then words()
    else
      x.told = false
    end if
  end if
end sub
