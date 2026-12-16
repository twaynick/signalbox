sub init()
  m.bg = m.top.FindNode("bg")
  m.ic = m.top.FindNode("ic")
  m.label = m.top.FindNode("label")
  m.label.font = fnt("mono", 28)
end sub

sub layout()
  x = 34
  if m.top.icon <> "" then
    m.ic.uri = "pkg:/images/nav_" + m.top.icon + ".png"
    m.ic.visible = true
    x = 80
  else
    m.ic.visible = false
  end if
  m.label.text = UCase(m.top.text)
  m.label.translation = [x, 0]
  w = x + Len(m.top.text) * 16 + 38
  if w < 220 then w = 220
  m.label.width = w - x - 20
  m.bg.width = w
  m.top.width = w
  paint()
end sub

sub paint()
  t = theme()
  if m.top.focused then
    m.bg.uri = "pkg:/images/btn_focus.9.png"
    m.label.color = t.bg
    m.ic.blendColor = t.bg
  else
    m.bg.uri = "pkg:/images/btn.9.png"
    m.label.color = t.cyan
    if not m.top.primary then m.label.color = t.bright
    m.ic.blendColor = t.cyan
  end if
end sub
