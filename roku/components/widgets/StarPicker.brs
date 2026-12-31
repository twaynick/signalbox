sub init()
  m.top.FindNode("openAnim").control = "start"
  m.top.FindNode("kickerLabel").font = fnt("mono", 24)
  m.top.FindNode("titleLabel").font = fnt("bold", 44)
  m.top.FindNode("words").font = fnt("regular", 32)
  m.list = []
  m.pops = []
  for i = 0 to 4
    p = m.top.FindNode("row").CreateChild("Poster")
    p.uri = "pkg:/images/star.png"
    p.width = 112
    p.height = 112
    p.translation = [i * 132, 0]
    p.id = "star" + i.ToStr()
    p.scaleRotateCenter = [56, 56]
    an = m.top.CreateChild("Animation")
    an.duration = 0.24
    an.easeFunction = "outQuad"
    ip = an.CreateChild("Vector2DFieldInterpolator")
    ip.key = [0.0, 0.6, 1.0]
    ip.keyValue = [[0.5, 0.5], [1.18, 1.18], [1.0, 1.0]]
    ip.fieldToInterp = p.id + ".scale"
    m.pops.Push(an)
    m.list.Push(p)
  end for
  m.at = 3
end sub

sub layout()
  m.top.FindNode("titleLabel").text = m.top.title
  ' Not rated yet: start in the middle
  m.at = m.top.stars
  if m.at < 1 or m.at > 5 then m.at = 3
  paint()
end sub

sub onTakeFocus()
  ' They light up one after another
  for i = 0 to m.at - 1
    m.pops[i].delay = 0.1 + i * 0.05
    m.pops[i].control = "start"
  end for
  paintAccent(m.top.FindNode("ring"))
  paintAccent(m.top.FindNode("kickerLabel"))
  m.top.FindNode("box").SetFocus(true)
end sub

sub paint()
  for i = 0 to 4
    if i < m.at then m.list[i].blendColor = theme().amber else m.list[i].blendColor = "0xFFFFFF33"
  end for
  words = "No rating"
  if m.at = 1 then words = "1 star"
  if m.at > 1 then words = m.at.ToStr() + " stars"
  m.top.FindNode("words").text = words
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return true
  if key = "left" and m.at > 0 then
    m.at = m.at - 1
    paint()
  else if key = "right" and m.at < 5 then
    m.at = m.at + 1
    paint()
    m.pops[m.at - 1].delay = 0
    m.pops[m.at - 1].control = "start"
  else if key = "OK" then
    m.top.picked = m.at
  else if key = "back" then
    m.top.closed = true
  end if
  ' Every key stops here while it's open
  return true
end function
