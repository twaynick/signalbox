sub init()
  m.all = m.top.FindNode("all")
  m.back = m.top.FindNode("back")
  m.frames = m.top.FindNode("frames")
  m.pause = m.top.FindNode("pause")
  m.tick = m.top.FindNode("tick")
  m.clock = CreateObject("roTimespan")
  m.waiting = false
  m.pause.ObserveField("fire", "onPause")
  m.tick.ObserveField("fire", "onTick")
  m.frames.ObserveField("loadStatus", "onLoaded")
  m.back.ObserveField("loadStatus", "onLoaded")
  onSize()
end sub

sub onSize()
  m.back.width = m.top.size
  m.back.height = m.top.size
  m.frames.frameWidth = m.top.size
  m.frames.frameHeight = m.top.size
end sub

sub onOn()
  finish()
  m.pause.control = "stop"
  if m.top.on and m.top.avatar <> "" then m.pause.control = "start"
end sub

sub onPause()
  if not m.top.on then return
  m.waiting = true
  base = m.global.server + "/avatars/"
  m.back.visible = m.top.ownColor
  if m.top.ownColor then m.back.uri = base + "back/" + m.top.avatar + ".png"
  m.frames.uri = base + "move/" + m.top.avatar + ".png"
  onLoaded() ' it may still have them from last time
end sub

sub onLoaded()
  if not m.waiting or m.frames.loadStatus <> "ready" then return
  if m.top.ownColor and m.back.loadStatus <> "ready" then return
  m.waiting = false
  m.frames.frame = 0
  m.clock.Mark()
  m.all.visible = true
  m.top.showing = true
  m.tick.control = "start"
end sub

sub onTick()
  n = Int(m.clock.TotalMilliseconds() * 36 / 2400)
  if n >= 36 then finish() else m.frames.frame = n
end sub

sub finish()
  m.waiting = false
  m.tick.control = "stop"
  m.all.visible = false
  if m.top.showing then m.top.showing = false
end sub
