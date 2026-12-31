' What the poster and square tiles share: growing with the focus, the picture fading in, and the progress bar catching up

sub tileInit()
  m.clip = m.top.FindNode("clip")
  m.inside = m.top.FindNode("inside")
  m.badgeBox = m.top.FindNode("badge")
  m.high = m.clip.maskSize[1]
  t = m.badgeBox.translation
  m.badgeAt = [t[0] - 8, t[1] - 8]
  m.art = m.top.FindNode("art")
  m.artAnim = m.top.FindNode("artAnim")
  m.barAnim = m.top.FindNode("barAnim")
  m.artClock = CreateObject("roTimespan")
  m.artWaits = false
  m.art.ObserveField("loadStatus", "onArtStatus")
  lift(0)
end sub

' on: 0 at rest, 1 with the focus. The list moves it from one to the other by itself.
' A mask doesn't follow the scale of the group it's in, so the mask gets its size by hand and only what's inside it is scaled.
sub lift(on as float)
  s = 0.96 + 0.06 * on
  if m.liftAt <> invalid and Abs(m.liftAt - s) < 0.001 then return
  m.liftAt = s
  w = 220 * s
  h = m.high * s
  x = 118 - w / 2
  y = 8 + m.high / 2 - h / 2
  m.clip.translation = [x, y]
  m.clip.maskSize = [w, h]
  m.inside.scale = [s, s]
  m.ring.translation = [x - 4 * s, y - 4 * s]
  m.ring.width = w + 8 * s
  m.ring.height = h + 8 * s
  m.badgeBox.scale = [s, s]
  m.badgeBox.translation = [x + m.badgeAt[0] * s, y + m.badgeAt[1] * s]
end sub

sub showArt(uri as string)
  if m.art.uri = uri then return
  m.artAnim.control = "stop"
  m.artWaits = Left(uri, 4) = "http"
  m.artClock.Mark()
  if m.artWaits then m.art.opacity = 0 else m.art.opacity = 1
  m.art.uri = uri
  ' One the TV still had is ready at once
  if m.art.loadStatus = "ready" or m.art.loadStatus = "failed" then onArtStatus()
end sub

sub onArtStatus()
  st = m.art.loadStatus
  if not m.artWaits or (st <> "ready" and st <> "failed") then return
  m.artWaits = false
  if st = "failed" or m.artClock.TotalMilliseconds() < 60 then
    m.art.opacity = 1
  else
    m.artAnim.control = "start"
  end if
end sub

' The bar goes from where it was the last time to where it is now, once
sub showBar(c as object, pct as dynamic)
  fill = m.top.FindNode("fill")
  m.barAnim.control = "stop"
  w = Int(220 * pct / 100) + 1
  fill.width = w
  if c.playKind = invalid or c.sid = invalid or pct <= 0 or pct >= 100 then return
  if m.global.barSeen = invalid then return
  seen = m.global.barSeen
  id = c.playKind + c.sid
  was = -1
  if seen.HasField(id) then
    was = seen.GetField(id)
    seen.SetField(id, w)
  else
    seen.AddField(id, "integer", false)
    seen.SetField(id, w)
  end if
  if was < 0 or w <= was then return
  m.top.FindNode("barTo").keyValue = [was, w]
  fill.width = was
  m.barAnim.control = "start"
end sub
