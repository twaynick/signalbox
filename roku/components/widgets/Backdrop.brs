sub init()
  m.front = m.top.FindNode("bdB")
  m.back = m.top.FindNode("bdA")
  m.want = ""
  m.settle = m.top.FindNode("settle")
  m.settle.ObserveField("fire", "load")
  m.fade = m.top.FindNode("fade")
  m.fadeIn = m.top.FindNode("fadeIn")
  m.fadeOut = m.top.FindNode("fadeOut")
  m.top.FindNode("bdA").ObserveField("loadStatus", "onLoaded")
  m.top.FindNode("bdB").ObserveField("loadStatus", "onLoaded")
end sub

' Smaller than the screen: the picture already has the right shape, so it's only stretched to fit
sub onSize()
  for each id in ["bdA", "bdB"]
    p = m.top.FindNode(id)
    p.loadWidth = 0
    p.loadHeight = 0
    p.loadDisplayMode = "scaleToFill"
    p.width = m.top.size[0]
    p.height = m.top.size[1]
  end for
end sub

sub onUri()
  m.want = m.top.uri
  if m.top.delay > 0 then
    m.settle.duration = m.top.delay
    m.settle.control = "stop"
    m.settle.control = "start"
  else
    load()
  end if
end sub

sub load()
  if m.want = m.front.uri and m.front.opacity > 0.99 then return
  if m.want = "" then
    swap(invalid)
    return
  end if
  if m.back.uri = m.want and m.back.loadStatus = "ready" then
    swap(m.back)
  else
    m.back.uri = m.want
  end if
end sub

sub onLoaded(event as object)
  p = event.GetRoSGNode()
  if p.uri <> m.want or p.isSameNode(m.front) then return
  st = p.loadStatus
  if st = "ready" then swap(p) else if st = "failed" then swap(invalid)
end sub

' Fades the new picture in over the old one (or the old one out, when there's no new one)
sub swap(incoming as dynamic)
  m.fade.control = "stop"
  old = m.front
  if incoming = invalid then
    m.fadeIn.fieldToInterp = m.back.id + ".opacity"
    m.fadeIn.keyValue = [m.back.opacity, 0.0]
  else
    m.fadeIn.fieldToInterp = incoming.id + ".opacity"
    m.fadeIn.keyValue = [incoming.opacity, 1.0]
  end if
  m.fadeOut.fieldToInterp = old.id + ".opacity"
  m.fadeOut.keyValue = [old.opacity, 0.0]
  m.fade.control = "start"
  if incoming <> invalid then
    m.back = old
    m.front = incoming
  end if
end sub
