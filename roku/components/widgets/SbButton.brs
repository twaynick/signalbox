sub init()
  m.bg = m.top.FindNode("bg")
  m.ic = m.top.FindNode("ic")
  m.label = m.top.FindNode("label")
  m.logos = m.top.FindNode("logos")
  m.label.font = fnt("mono", 28)
end sub

sub onFocused()
  if m.top.compact then layout() else paint()
end sub

sub onPressed()
  if m.top.pressed <> true then return
  m.top.FindNode("body").scaleRotateCenter = [m.top.width / 2, 40]
  m.top.FindNode("pressAnim").control = "start"
end sub

sub layout()
  ' Round and icon only until focused
  if m.top.compact and m.top.icon <> "" and not m.top.focused then
    m.ic.uri = "pkg:/images/nav_" + m.top.icon + ".png"
    m.ic.visible = true
    m.ic.translation = [23, 23]
    m.logos.RemoveChildrenIndex(m.logos.GetChildCount(), 0)
    m.label.text = ""
    m.label.visible = false
    m.bg.width = 80
    m.top.width = 80
    paint()
    return
  end if
  m.label.visible = true
  m.ic.translation = [30, 23]
  x = 34
  if m.top.icon <> "" then
    m.ic.uri = "pkg:/images/nav_" + m.top.icon + ".png"
    m.ic.visible = true
    x = 80
  else
    m.ic.visible = false
  end if
  ' Service logos keep their own colours, so they're never tinted
  m.logos.RemoveChildrenIndex(m.logos.GetChildCount(), 0)
  if m.top.logo <> "" then
    lx = 0
    for each name in m.top.logo.Split(",")
      p = m.logos.CreateChild("Poster")
      p.uri = "pkg:/images/logo_" + name + ".png"
      p.width = 34
      p.height = 34
      p.translation = [lx, 0]
      lx = lx + 40
    end for
    x = 26 + lx + 14
  end if
  m.label.text = UCase(m.top.text)
  m.label.translation = [x, 0]
  w = x + Len(m.top.text) * 16 + 38
  if w < m.top.minWidth and not m.top.compact then w = m.top.minWidth
  ' Centred in the space after the icon or logos, with the same padding on the right as on the left
  m.label.width = w - x - 34
  m.bg.width = w
  m.top.width = w
  paint()
end sub

sub paint()
  t = theme()
  round = m.top.compact and m.top.icon <> ""
  if m.top.focused then
    m.bg.uri = accentImg("btn_focus")
    if round then m.bg.uri = accentImg("rbtn_focus")
    m.label.color = t.bg
    m.ic.blendColor = t.bg
  else
    m.bg.uri = "pkg:/images/btn.9.png"
    if round then m.bg.uri = "pkg:/images/rbtn.9.png"
    m.label.color = t.cyan
    if not m.top.primary then m.label.color = t.bright
    m.ic.blendColor = t.cyan
  end if
end sub
