sub init()
  paintAccent(m.top)
  m.top.FindNode("title").font = fnt("semibold", 30)
  m.top.FindNode("size").font = fnt("mono", 30)
  m.top.FindNode("facts").font = fnt("regular", 26)
  m.top.FindNode("perEp").font = fnt("mono", 22)
  m.top.FindNode("why").font = fnt("regular", 24)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  ' The screen marks a row grabbed on the content node itself
  if m.watching = invalid or not m.watching.IsSameNode(c) then
    c.ObserveField("grabbed", "show")
    m.watching = c
  end if
  t = theme()
  m.top.FindNode("title").text = c.title
  size = m.top.FindNode("size")
  why = m.top.FindNode("why")
  if c.grabbed = true then
    size.text = "GRABBED"
    size.color = t.green
  else
    size.text = c.size
    size.color = t.cyan
  end if
  m.top.FindNode("facts").text = c.facts
  m.top.FindNode("perEp").text = UCase(orEmpty(c.perEp))
  why.text = c.why
  if c.rejected = true then
    why.color = t.amber
    m.top.FindNode("title").color = t.text
  else
    why.color = t.green
    m.top.FindNode("title").color = t.white
  end if
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.listHasFocus = false then on = 0
  m.top.FindNode("ring").opacity = on
end sub
