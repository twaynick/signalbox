sub init()
  m.top.visible = false
  m.top.scale = [0.75, 0.75]
  m.rolling = m.top.FindNode("rolling")
  m.roll = m.top.FindNode("roll")
  m.on = false
end sub

sub onLabel()
  m.label = m.top.label
  m.top.id = m.label.id + "Logo" ' the animation finds this node by its name
  m.top.FindNode("rollOn").fieldToInterp = m.top.id + ".at"
  m.home = m.label.translation
  m.label.ObserveField("text", "onChange")
  m.label.ObserveField("visible", "onChange")
  onChange()
end sub

sub onAt()
  m.rolling.frame = Int(m.top.at) mod 42
end sub

sub onChange()
  busy = m.label.visible and m.label.text = "Loading…"
  if busy = m.on then return
  m.on = busy
  if busy then
    ' Above a centred label; otherwise in front of it, with the words moved along
    if m.label.horizAlign = "center" then
      m.top.translation = [m.home[0] + m.label.width / 2 - 36, m.home[1] - 92]
    else
      m.top.translation = [m.home[0], m.home[1] - 18]
      m.label.translation = [m.home[0] + 92, m.home[1]]
    end if
    m.roll.control = "start"
  else
    m.label.translation = m.home
    m.roll.control = "stop"
  end if
  m.top.visible = busy
end sub
