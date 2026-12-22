sub init()
  m.sheet = m.top.FindNode("sheet")
end sub

sub onSize()
  w = m.top.frameWidth
  h = m.top.frameHeight
  if w = 0 or h = 0 then return
  m.sheet.width = w * m.top.cols
  m.sheet.height = h * m.top.rows
  m.top.clippingRect = [0, 0, w, h]
  onFrame()
end sub

sub onFrame()
  n = m.top.frame
  cols = m.top.cols
  if cols < 1 then return
  m.sheet.translation = [-(n mod cols) * m.top.frameWidth, -Int(n / cols) * m.top.frameHeight]
end sub
