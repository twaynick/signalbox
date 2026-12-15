sub init()
  m.top.FindNode("num").font = fnt("mono", 36)
  m.top.FindNode("title").font = fnt("semibold", 30)
  m.top.FindNode("meta").font = fnt("regular", 24)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  num = m.top.FindNode("num")
  if c.done = true then
    num.text = "✓"
    num.color = theme().green
  else
    num.text = c.number
    num.color = theme().cyan
  end if
  m.top.FindNode("title").text = c.title
  m.top.FindNode("meta").text = c.ShortDescriptionLine1
  pct = c.pct
  if pct = invalid then pct = 0
  visible_ = pct > 0 and pct < 100 and c.done <> true
  m.top.FindNode("track").visible = visible_
  fill = m.top.FindNode("fill")
  fill.visible = visible_
  fill.width = Int(400 * pct / 100)
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.listHasFocus = false then on = 0
  m.top.FindNode("ring").opacity = on
end sub
