sub init()
  paintAccent(m.top)
  m.top.FindNode("num").font = fnt("mono", 44)
  m.top.FindNode("title").font = fnt("semibold", 32)
  m.top.FindNode("meta").font = fnt("mono", 22)
  m.top.FindNode("overview").font = fnt("regular", 24)
  m.top.FindNode("doneText").font = fnt("mono", 18)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  still = m.top.FindNode("still")
  num = m.top.FindNode("num")
  if c.HDPosterUrl <> invalid and c.HDPosterUrl <> "" then
    still.uri = c.HDPosterUrl
    num.text = ""
  else
    still.uri = "pkg:/images/poster_blank.png"
    num.text = "E" + c.number
  end if
  m.top.FindNode("title").text = c.number + ".  " + c.title
  m.top.FindNode("meta").text = UCase(c.ShortDescriptionLine1)
  m.top.FindNode("overview").text = c.text
  pct = c.pct
  if pct = invalid then pct = 0
  partly = pct > 0 and pct < 100 and c.done <> true
  m.top.FindNode("track").visible = partly
  fill = m.top.FindNode("fill")
  fill.visible = partly
  fill.width = Int(284 * pct / 100)
  m.top.FindNode("done").visible = c.done = true
end sub

sub onFocus()
  on = m.top.focusPercent
  if not m.top.listHasFocus then on = 0
  m.top.FindNode("ring").opacity = on
end sub
