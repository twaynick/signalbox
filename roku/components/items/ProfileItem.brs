sub init()
  m.top.FindNode("initial").font = fnt("bold", 96)
  m.top.FindNode("name").font = fnt("semibold", 32)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  m.top.FindNode("face").blendColor = c.color
  m.top.FindNode("initial").text = UCase(Left(c.title, 1))
  m.top.FindNode("name").text = c.title
  ' Their picture when they picked one, else their initial on their colour; both round
  pic = m.top.FindNode("pic")
  has = c.pic <> invalid and c.pic <> ""
  pic.visible = has
  m.top.FindNode("initial").visible = not has
  if has then m.top.FindNode("pic").uri = c.pic
  ' A background colour they picked goes behind the drawing (or their letter); a picture's own colour is in the picture
  bg = ""
  if c.bg <> invalid then bg = c.bg
  face = m.top.FindNode("face")
  if bg <> "" then face.blendColor = bg
  face.visible = (bg <> "" or not has)
  m.top.FindNode("shade").visible = (bg <> "")
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.gridHasFocus = false then on = 0
  m.top.FindNode("ring").opacity = on
  if on > 0.5 then
    m.top.FindNode("name").color = "0xFFFFFFFF"
  else
    m.top.FindNode("name").color = "0xC8D6E5FF"
  end if
end sub
