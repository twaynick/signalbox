sub init()
  paintAccent(m.top)
  m.top.FindNode("title").font = fnt("bold", 34)
  m.top.FindNode("state").font = fnt("mono", 26)
  m.top.FindNode("why").font = fnt("regular", 26)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  art = m.top.FindNode("art")
  ' Rows with no picture (Downloads) start at the left edge
  x = 124
  if c.noArt = true then x = 30
  art.visible = c.noArt <> true
  m.top.FindNode("title").translation = [x, 18]
  m.top.FindNode("track").translation = [x, 70]
  m.top.FindNode("track").width = 1534 - x
  m.top.FindNode("fill").translation = [x, 70]
  m.top.FindNode("why").translation = [x, 90]
  m.top.FindNode("why").width = 1534 - x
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
  fill.width = Int((1534 - x) * pct / 100)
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
