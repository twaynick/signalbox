sub init()
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("titleLabel").font = fnt("bold", 44)
  m.top.FindNode("text").font = fnt("regular", 28)
  m.top.FindNode("wait").font = fnt("regular", 34)
  m.dots = 0
  m.tick = m.top.CreateChild("Timer")
  m.tick.duration = 0.5
  m.tick.repeat = true
  m.tick.ObserveField("fire", "onTick")
  m.top.FindNode("ring").blendColor = accent().hex + "66"
  m.qr = m.top.FindNode("qr")
  m.qr.ObserveField("loadStatus", "onQr")
  onMode()
end sub

sub onTitle()
  m.top.FindNode("titleLabel").text = m.top.title
end sub

' "wait": the server is getting the trailer from YouTube. "qr": it couldn't, so scan to watch on a phone.
sub onMode()
  waiting = m.top.mode = "wait"
  ' Nothing to scan when there's no YouTube video for it: just the reason
  hasQr = not waiting and m.top.video <> ""
  m.top.FindNode("plate").visible = hasQr
  m.qr.visible = hasQr
  m.top.FindNode("wait").visible = waiting
  if waiting then
    if m.top.lib <> "" then
      m.top.FindNode("text").text = "Trailarr is getting it for your server. This can take a minute the first time. Back to cancel."
    else
      m.top.FindNode("text").text = "Your server is getting it from YouTube. This takes a few seconds the first time. Back to cancel."
    end if
    m.tick.control = "start"
    onTick()
  else
    m.tick.control = "stop"
    lead = ""
    if m.top.note <> "" then lead = m.top.note + ". "
    if hasQr then
      m.top.FindNode("text").text = lead + "Scan with your phone's camera to watch it there. Press OK or Back to close."
    else
      m.top.FindNode("text").text = lead + "Press OK or Back to close."
    end if
  end if
end sub

sub onTick()
  m.dots = (m.dots + 1) Mod 4
  m.top.FindNode("wait").text = "Getting the trailer" + String(m.dots, ".")
end sub

sub onVideo()
  m.asks = 0
  m.top.mode = "wait"
  ask()
end sub

sub ask()
  if m.top.closed then return
  m.asks = m.asks + 1
  if m.top.lib <> "" then
    path = "/api/tv/trailer/get/" + m.top.lib
    if m.top.video <> "" then path = path + "?yt=" + m.top.video.EncodeUriComponent()
    apiCall("fetch", "GET", path)
  else
    apiCall("fetch", "GET", "/api/tv/trailer/fetch/" + m.top.video)
  end if
end sub

sub handleApi(id as string, r as object)
  if id <> "fetch" or m.top.closed then return
  state = "failed"
  why = ""
  if r.ok and r.data <> invalid then
    state = orEmpty(r.data.state)
    why = orEmpty(r.data.why)
  else if r.status = 404 and r.data <> invalid and orEmpty(r.data.error) = "Not found" then
    ' The server doesn't know this route: it's older than the TV app
    why = "Your SignalBox server needs an update (0.58 or newer) to play trailers on the TV"
    m.oldServer = true
  else
    why = errorText(r)
  end if
  if state = "ready" then
    if r.data.extra <> invalid then m.top.extra = orEmpty(r.data.extra)
    m.top.ready = true
  else if state = "fetching" and m.asks < 90 then
    if m.again = invalid then
      m.again = m.top.CreateChild("Timer")
      m.again.duration = 2
      m.again.ObserveField("fire", "ask")
    end if
    m.again.control = "start"
  else if m.top.lib <> "" and m.top.video <> "" and m.oldServer <> true then
    ' Trailarr couldn't get it, but the YouTube video is known: the server fetches that one itself
    m.top.lib = ""
    m.asks = 0
    m.top.mode = "wait"
    onMode()
    ask()
  else
    if state = "fetching" then why = "It's taking too long"
    showQr(why)
  end if
end sub

sub showQr(why as string)
  m.top.note = why
  m.qr.opacity = 0
  if m.top.video = "" then
    m.top.mode = "qr"
    return
  end if
  ' scale 8 keeps each PNG row a whole number of bytes
  m.qr.uri = m.global.server + "/api/tv/trailer/qr.png?scale=8&v=" + m.top.video.EncodeUriComponent()
  m.top.mode = "qr"
end sub

sub onQr()
  if m.qr.loadStatus = "failed" then
    ' No picture (an old server, or it can't be reached): no blank square, just the reason
    m.top.FindNode("plate").visible = false
    lead = ""
    if m.top.note <> "" then lead = m.top.note + ". "
    m.top.FindNode("text").text = lead + "Press OK or Back to close."
    return
  end if
  if m.qr.loadStatus <> "ready" then return
  w = m.qr.bitmapWidth
  m.qr.width = w
  m.qr.height = m.qr.bitmapHeight
  m.qr.translation = [190 + Int((420 - w) / 2), 170 + Int((420 - m.qr.bitmapHeight) / 2)]
  m.qr.opacity = 1
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return true
  if key = "back" or (key = "OK" and m.top.mode = "qr") then
    m.top.closed = true
    if m.again <> invalid then m.again.control = "stop"
  end if
  ' Every key stops here while it's up
  return true
end function
