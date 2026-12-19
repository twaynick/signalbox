sub init()
  paintAccent(m.top)
  m.title = m.top.FindNode("title")
  m.title.font = fnt("semibold", 26)
  m.sub = m.top.FindNode("sub")
  m.sub.font = fnt("regular", 22)
  m.ring = m.top.FindNode("ring")
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  m.top.FindNode("art").uri = c.HDPosterUrl
  m.title.text = c.title
  m.sub.text = c.ShortDescriptionLine1
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.rowListHasFocus <> true then on = 0
  m.ring.opacity = on
  if on > 0.5 then
    m.title.color = "0xFFFFFFFF"
  else
    m.title.color = "0xE6EDF5FF"
  end if
end sub
