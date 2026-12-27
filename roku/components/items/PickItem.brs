sub init()
  paintAccent(m.top)
end sub

' The content says how wide the line is (w), how far in the words start (pad), and with big = true
' it's the larger text of the pop-up list. now = true marks the one that's on screen.
sub show()
  c = m.top.itemContent
  if c = invalid then return
  if m.watching = invalid or not m.watching.IsSameNode(c) then
    if m.watching <> invalid then m.watching.UnobserveFieldScoped("now")
    c.ObserveFieldScoped("now", "onFocus")
    m.watching = c
  end if
  m.top.FindNode("here").width = c.w
  m.top.FindNode("focus").width = c.w
  t = m.top.FindNode("title")
  t.translation = [c.pad, 0]
  t.width = c.w - c.pad * 2
  if c.big = true then t.font = fnt("regular", 30) else t.font = fnt("mono", 26)
  t.text = c.title
  v = m.top.FindNode("value")
  v.visible = orEmpty(c.value) <> ""
  if v.visible then
    v.font = fnt("regular", 26)
    v.width = 520
    v.translation = [c.w - c.pad - 520, 0]
    v.text = c.value
    t.width = c.w - c.pad * 2 - 540
    if Len(c.value) < 12 then
      t.width = c.w - c.pad * 2 - 160
      v.width = 150
      v.translation = [c.w - c.pad - 150, 0]
    end if
  end if
  onFocus()
end sub

sub onFocus()
  c = m.top.itemContent
  if c = invalid then return
  on = m.top.focusPercent
  if m.top.listHasFocus <> true then on = 0
  m.top.FindNode("focus").opacity = on
  m.top.FindNode("here").visible = m.top.listHasFocus <> true and c.now = true
  t = m.top.FindNode("title")
  v = m.top.FindNode("value")
  if on > 0.5 then v.color = "0x0A0C10FF" else v.color = "0x8798ADFF"
  if on > 0.5 then
    t.color = "0x0A0C10FF"
  else if c.big = true then
    t.color = "0xC8D6E5FF"
  else
    t.color = "0x8798ADFF"
  end if
end sub
