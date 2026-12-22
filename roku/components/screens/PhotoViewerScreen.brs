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
  m.top.FindNode("name").text = x.name
  m.top.FindNode("when").text = whenText(x.t) + "  ·  " + (m.i + 1).ToStr() + " of " + m.items.Count().ToStr()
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

function whenText(t as dynamic) as string
  if t = invalid then return ""
  dt = CreateObject("roDateTime")
  dt.FromSeconds(Int(t / 1000))
  dt.ToLocalTime()
  names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
  h = dt.GetHours()
  ampm = "AM"
  if h >= 12 then ampm = "PM"
  h12 = h Mod 12
  if h12 = 0 then h12 = 12
  return names[dt.GetMonth() - 1] + " " + dt.GetDayOfMonth().ToStr() + ", " + dt.GetYear().ToStr() + " at " + h12.ToStr() + ":" + pad2(dt.GetMinutes()) + " " + ampm
end function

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
end sub
