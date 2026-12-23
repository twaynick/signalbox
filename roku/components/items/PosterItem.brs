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
  ' An album cover is square: it sits in the middle of the tile instead of being cut to a poster
  square = false
  if c.square <> invalid then square = c.square
  m.top.FindNode("plate").visible = square
  if square then
    art.translation = [0, 55]
    art.height = 220
    art.loadHeight = 220
  else
    art.translation = [0, 0]
    art.height = 330
    art.loadHeight = 330
  end if
  if c.HDPosterUrl = invalid or c.HDPosterUrl = "" then
    art.uri = "pkg:/images/poster_blank.png"
    initials.text = UCase(Left(c.title, 2))
  else
    art.uri = c.HDPosterUrl
  end if
  four = m.top.FindNode("four")
  four.visible = false
  if c.four <> invalid and c.four.Count() = 4 then
    if four.GetChildCount() = 0 then
      for i = 0 to 3
        p = four.CreateChild("Poster")
        p.width = 110
        p.height = 165
        p.loadWidth = 110
        p.loadHeight = 165
        p.loadDisplayMode = "scaleToZoom"
        p.translation = [(i mod 2) * 110, Int(i / 2) * 165]
      end for
    end if
    for i = 0 to 3
      four.GetChild(i).uri = c.four[i]
    end for
    four.visible = true
  end if
  m.title.text = c.title
  m.sub.text = c.ShortDescriptionLine1
  pct = 0
  if c.pct <> invalid then pct = c.pct
  m.top.FindNode("track").visible = pct > 0 and pct < 100
  fill = m.top.FindNode("fill")
  fill.visible = pct > 0 and pct < 100
  fill.width = Int(220 * pct / 100) + 1 ' never 0: that means the picture's own size
  if c.badgeColor <> invalid and c.badgeColor <> "" then fill.blendColor = c.badgeColor
  badge = m.top.FindNode("badge")
  if c.badge <> invalid and c.badge <> "" then
    badge.visible = true
    bt = m.top.FindNode("badgeText")
    bt.text = UCase(c.badge)
    bt.color = c.badgeColor
    centerChip(m.top.FindNode("badgeBg"), bt, 13, 34, 12)
  else
    badge.visible = false
  end if
end sub

sub onFocus()
  ' Show the ring only on the focused tile of the list that has the focus
  on = m.top.focusPercent
  if m.top.gridHasFocus <> true and m.top.rowListHasFocus <> true and m.top.listHasFocus <> true then on = 0
  m.ring.opacity = on
  if on > 0.5 then
    m.title.color = "0xFFFFFFFF"
  else
    m.title.color = "0xE6EDF5FF"
  end if
end sub
