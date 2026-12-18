sub init()
  paintAccent(m.top)
  m.top.FindNode("name").font = fnt("semibold", 22)
  m.top.FindNode("role").font = fnt("regular", 20)
  m.top.FindNode("initials").font = fnt("mono", 40)
end sub

sub show()
  c = m.top.itemContent
  if c = invalid then return
  photo = m.top.FindNode("photo")
  initials = m.top.FindNode("initials")
  if c.HDPosterUrl = invalid or c.HDPosterUrl = "" then
    photo.uri = "pkg:/images/poster_blank.png"
    words = c.title.Split(" ")
    t = ""
    for each w in words
      if Len(t) < 2 and Len(w) > 0 then t = t + Left(w, 1)
    end for
    initials.text = UCase(t)
  else
    photo.uri = c.HDPosterUrl
    initials.text = ""
  end if
  m.top.FindNode("name").text = c.title
  m.top.FindNode("role").text = c.ShortDescriptionLine1
end sub

sub onFocus()
  on = m.top.focusPercent
  if m.top.listHasFocus <> true and m.top.rowListHasFocus <> true then on = 0
  m.top.FindNode("ring").opacity = on
end sub
