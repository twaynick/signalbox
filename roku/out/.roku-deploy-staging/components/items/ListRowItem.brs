sub init()
  m.top.FindNode("title").font = fnt("bold", 34)
  m.top.FindNode("state").font = fnt("mono", 26)
  m.top.FindNode("why").font = fnt("regular", 26)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  art = m.top.FindNode("art")
  if c.HDPosterUrl = invalid or c.HDPosterUrl = "" then
    art.uri = "pkg:/images/poster_blank.png"
  else
    art.uri = c.HDPosterUrl
  end if
  m.top.FindNode("title").text = c.title
  color = stateColor(c.state)
  st = m.top.FindNode("state")
  st.text = UCase(c.label)
  st.color = color
  fill = m.top.FindNode("fill")
  pct = c.pct
  if pct = invalid then pct = 0
  fill.width = Int(1410 * pct / 100)
  fill.color = color
  m.top.FindNode("why").text = c.why
  ready = c.state = "ready"
  if ready then
    m.top.FindNode("bgBox").blendColor = "0xE8FFF5FF"
  else
    m.top.FindNode("bgBox").blendColor = "0xFFFFFFFF"
  end if
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.listHasFocus = false then on = 0
  m.top.FindNode("ring").opacity = on
end sub
