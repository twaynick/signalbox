sub init()
  paintAccent(m.top)
  m.title = m.top.FindNode("title")
  m.title.font = fnt("semibold", 26)
  m.sub = m.top.FindNode("sub")
  m.sub.font = fnt("regular", 22)
  m.top.FindNode("initials").font = fnt("mono", 48)
  m.top.FindNode("badgeText").font = fnt("mono", 20)
  m.ring = m.top.FindNode("ring")
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  art = m.top.FindNode("art")
  initials = m.top.FindNode("initials")
  initials.text = ""
  if c.HDPosterUrl = invalid or c.HDPosterUrl = "" then
    art.uri = "pkg:/images/poster_blank.png"
    initials.text = UCase(Left(c.title, 2))
  else
    art.uri = c.HDPosterUrl
  end if
  m.title.text = c.title
  m.sub.text = c.ShortDescriptionLine1
  ' A photo has only a date under it: right under the picture
  if c.title = "" then m.sub.translation = [8, 242] else m.sub.translation = [8, 278]
  pct = 0
  if c.pct <> invalid then pct = c.pct
  m.top.FindNode("track").visible = pct > 0 and pct < 100
  m.top.FindNode("fill").visible = pct > 0 and pct < 100
  m.top.FindNode("fill").width = Int(220 * pct / 100) + 1 ' never 0: that means the picture's own size
  badge = m.top.FindNode("badge")
  if c.badge <> invalid and c.badge <> "" then
    badge.visible = true
    bt = m.top.FindNode("badgeText")
    bt.text = c.badge
    centerChip(m.top.FindNode("badgeBg"), bt, 11, 30, 12)
  else
    badge.visible = false
  end if
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.gridHasFocus <> true and m.top.rowListHasFocus <> true and m.top.listHasFocus <> true then on = 0
  m.ring.opacity = on
  if on > 0.5 then
    m.title.color = "0xFFFFFFFF"
  else
    m.title.color = "0xE6EDF5FF"
  end if
end sub
