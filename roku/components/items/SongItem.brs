sub init()
  paintAccent(m.top)
  m.top.FindNode("ring").uri = accentImg("card_focus")
  m.top.FindNode("n").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("regular", 28)
  m.top.FindNode("artist").font = fnt("regular", 24)
  m.top.FindNode("len").font = fnt("mono", 24)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  ' The playing song changes while the list is up: listen for it on this row's content
  if m.watching = invalid or not m.watching.IsSameNode(c) then
    if m.watching <> invalid then m.watching.UnobserveFieldScoped("now")
    c.ObserveFieldScoped("now", "show")
    m.watching = c
  end if
  m.top.FindNode("n").text = orEmpty(c.num)
  m.top.FindNode("title").text = c.title
  m.top.FindNode("artist").text = orEmpty(c.artist)
  m.top.FindNode("len").text = orEmpty(c.len)
  now = c.now = true
  a = accent().hex + "FF"
  if now then
    m.top.FindNode("title").color = a
    m.top.FindNode("n").color = a
  else
    m.top.FindNode("title").color = "0xE6EDF5FF"
    m.top.FindNode("n").color = "0x8798ADFF"
  end if
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.listHasFocus <> true then on = 0
  m.top.FindNode("ring").opacity = on
end sub
