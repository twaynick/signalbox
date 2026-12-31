sub init()
  m.top.FindNode("openAnim").control = "start"
  m.box = m.top.FindNode("box")
  m.top.FindNode("kickerLabel").font = fnt("mono", 24)
  m.top.FindNode("titleLabel").font = fnt("bold", 44)
  m.top.FindNode("messageLabel").font = fnt("regular", 30)
  m.btns = []
  m.index = 0
end sub

sub layout()
  m.top.FindNode("kickerLabel").text = m.top.kicker
  t = m.top.FindNode("titleLabel")
  t.text = m.top.title
  msg = m.top.FindNode("messageLabel")
  msg.text = m.top.message
  ' Message height decides where the buttons go
  lines = 0
  if m.top.message <> "" then lines = Int(Len(m.top.message) / 46) + 1
  y = 160 + lines * 42 + 50
  row = m.top.FindNode("btnRow")
  row.RemoveChildrenIndex(row.GetChildCount(), 0)
  m.btns = []
  x = 0
  if m.top.buttons <> invalid then
    for i = 0 to m.top.buttons.Count() - 1
      b = row.CreateChild("SbButton")
      b.primary = (i = 0)
      b.text = m.top.buttons[i]
      if m.top.stacked then
        ' One choice per line (a list to pick from), all as wide as the box; the one in use is marked
        b.minWidth = 788
        if i = m.top.current and m.top.markCurrent then b.text = m.top.buttons[i] + "  *"
        b.translation = [0, i * 96]
      else
        b.translation = [x, 0]
        x = x + b.width + 20
      end if
      m.btns.Push(b)
    end for
  end if
  row.translation = [56, y]
  h = y + 80 + 56
  if m.top.stacked and m.btns.Count() > 0 then h = y + m.btns.Count() * 96 - 16 + 56
  if m.top.stacked and m.top.current >= 0 and m.top.current < m.btns.Count() then m.index = m.top.current
  m.top.FindNode("card").height = h
  m.top.FindNode("ring").height = h
  m.box.translation = [510, Int((1080 - h) / 2)]
  paint()
end sub

sub paint()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (i = m.index)
  end for
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return true
  back_ = "left"
  fwd = "right"
  if m.top.stacked then
    back_ = "up"
    fwd = "down"
  end if
  if key = back_ and m.index > 0 then
    m.index = m.index - 1
    paint()
  else if key = fwd and m.index < m.btns.Count() - 1 then
    m.index = m.index + 1
    paint()
  else if key = "OK" then
    m.top.buttonSelected = m.index
  else if key = "back" then
    m.top.closed = true
  end if
  ' Every key stops here while the question is up
  return true
end function
