sub init()
  m.top.FindNode("name").font = fnt("semibold", 40)
  m.top.FindNode("when").font = fnt("mono", 26)
  m.top.FindNode("hint").font = fnt("mono", 24)
  m.top.FindNode("wait").font = fnt("regular", 30)
  m.pic = m.top.FindNode("pic")
  m.pic.ObserveField("loadStatus", "onLoaded")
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
  if x.v = true then
    m.pic.visible = false
    m.top.FindNode("wait").visible = false
    c = CreateObject("roSGNode", "ContentNode")
    c.url = x.file
    c.streamFormat = "mp4"
    c.title = x.name
    m.video.content = c
    m.video.visible = true
    m.video.control = "play"
  else
    m.video.visible = false
    m.top.FindNode("wait").visible = true
    m.pic.visible = true
    m.pic.uri = x.full
    ' The next one loads while this one is on screen
    if m.i + 1 < m.items.Count() and m.items[m.i + 1].v <> true then m.top.FindNode("next").uri = m.items[m.i + 1].full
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

sub onLoaded()
  st = m.pic.loadStatus
  if st = "ready" then
    m.top.FindNode("wait").visible = false
  else if st = "failed" then
    m.top.FindNode("wait").text = "This photo couldn't be shown."
  end if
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
  m.top.FindNode("wait").text = "Loading…"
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
