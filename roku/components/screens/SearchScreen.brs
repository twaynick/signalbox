sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("hint").font = fnt("regular", 28)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("tip").font = fnt("regular", 22)
  m.keyboard = m.top.FindNode("keyboard")
  m.keyboard.ObserveField("text", "onText")
  ' Dark keys to match the rest of the app (the stock keyboard is bright blue)
  t = theme()
  m.keyboard.keyColor = t.text
  m.keyboard.focusedKeyColor = t.bg
  m.keyboard.focusBitmapUri = accentImg("key_focus")
  ' No picture behind the keys: a 9-patch there was drawn at its own small size, a stray box in the middle
  m.keyboard.keyboardBitmapUri = "pkg:/images/clear.png"
  if m.keyboard.HasField("showTextEditBox") then m.keyboard.showTextEditBox = false
  box_ = m.keyboard.textEditBox
  if box_ <> invalid then box_.visible = false
  m.fieldText = m.top.FindNode("fieldText")
  m.fieldText.font = fnt("semibold", 36)
  showField()
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("itemSelected", "onSelect")
  m.wait = m.top.FindNode("wait")
  m.wait.ObserveField("fire", "search")
end sub

sub onTakeFocus()
  if m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 and m.inGrid = true then
    m.grid.SetFocus(true)
  else
    m.keyboard.SetFocus(true)
  end if
end sub
sub onResumed()
end sub
sub onLeaving()
  m.wait.control = "stop"
end sub

sub showField()
  t = theme()
  if m.keyboard.text = "" then
    if m.global.canMusic = true and m.global.canBooks = true then
      m.fieldText.text = "Movie, show, music, book"
    else if m.global.canMusic = true then
      m.fieldText.text = "Movie, show or music"
    else if m.global.canBooks = true then
      m.fieldText.text = "Movie, show or book"
    else
      m.fieldText.text = "Movie or show"
    end if
    m.fieldText.color = t.muted
  else
    m.fieldText.text = m.keyboard.text + "_"
    m.fieldText.color = t.white
  end if
end sub

sub onText()
  showField()
  m.wait.control = "stop"
  m.wait.control = "start"
end sub

sub search()
  term = m.keyboard.text.Trim()
  if Len(term) < 2 then
    m.grid.content = invalid
    m.top.FindNode("status").text = ""
    m.top.FindNode("hint").visible = true
    return
  end if
  m.top.FindNode("hint").visible = false
  m.top.FindNode("status").text = "Searching…"
  m.term = term
  apiCall("search", "GET", "/api/tv/search?term=" + term.EncodeUriComponent())
end sub

sub handleApi(id as string, r as object)
  status = m.top.FindNode("status")
  if id = "search" then
    if not r.ok then
      status.text = errorText(r)
      return
    end if
    root = CreateObject("roSGNode", "ContentNode")
    ' "christmas": the category comes before the titles with that word in them
    if r.data.categories <> invalid then
      for each c in r.data.categories
        four = []
        if c.posters.Count() = 4 then
          for each p in c.posters
            four.Push(mediaUrl(p))
          end for
        end if
        item(root, { title: c.title, HDPosterUrl: mediaUrl(c.poster), ShortDescriptionLine1: inCategory(c), mkind: "category", ext: "", lib: c.id, have: true, badge: "Category", badgeColor: theme().violet, pct: 0, square: false, four: four, movies: c.movies, shows: c.shows })
      end for
    end if
    for each x in r.data.results
      have = x.libraryId <> invalid and (x.type = "show" or x.hasFile = true)
      sub_ = "Movie"
      if x.type = "show" then sub_ = "Show"
      if x.year <> invalid then sub_ = x.year.ToStr() + " · " + sub_
      badge = ""
      badgeColor = theme().green
      if have then badge = "Watch"
      if not have and x.libraryId <> invalid then
        badge = "Tracked"
        badgeColor = theme().amber
      end if
      lib = ""
      if x.libraryId <> invalid then lib = x.libraryId.ToStr()
      tmdb = ""
      if x.tmdbId <> invalid then tmdb = x.tmdbId.ToStr()
      item(root, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, mkind: x.type, ext: x.extId.ToStr(), lib: lib, have: have, badge: badge, badgeColor: badgeColor, pct: 0, square: false, trailer: orEmpty(x.trailer), tmdb: tmdb })
    end for
    ' Music after the titles: the artists that match, then albums (theirs too)
    if r.data.music <> invalid and r.data.music.artists <> invalid then
      for each a in r.data.music.artists
        item(root, { title: a.name, HDPosterUrl: mediaUrl(a.cover), ShortDescriptionLine1: countText(a.albums, "album", "albums"), mkind: "artist", ext: "", lib: a.id, have: true, badge: "Artist", badgeColor: theme().violet, pct: 0, square: true })
      end for
    end if
    if r.data.music <> invalid and r.data.music.albums <> invalid then
      for each a in r.data.music.albums
        sub_ = orEmpty(a.artist)
        if a.year <> invalid and a.year > 0 then sub_ = sub_ + " · " + a.year.ToStr()
        item(root, { title: a.title, HDPosterUrl: mediaUrl(a.cover), ShortDescriptionLine1: sub_, mkind: "album", ext: "", lib: a.id, have: true, badge: "Album", badgeColor: theme().violet, pct: 0, square: true })
      end for
    end if
    if r.data.books <> invalid then
      for each b in r.data.books
        item(root, { title: b.title, HDPosterUrl: mediaUrl(b.cover), ShortDescriptionLine1: orEmpty(b.author), mkind: "book", ext: "", lib: b.id, have: true, badge: "Audiobook", badgeColor: theme().violet, pct: b.pct, square: true })
      end for
    end if
    m.grid.content = root
    if root.GetChildCount() = 0 then
      status.text = "Nothing found for " + Chr(34) + m.term + Chr(34) + "."
    else
      status.text = ""
    end if
  end if
end sub

sub onSelect()
  x = m.grid.content.GetChild(m.grid.itemSelected)
  if x.mkind = "category" then
    go("LibraryScreen", { cat: x.lib, name: x.title, movies: x.movies, shows: x.shows })
    return
  end if
  if x.mkind = "book" then
    go("BookScreen", { id: x.lib })
    return
  end if
  if x.mkind = "artist" then
    go("ArtistScreen", { id: x.lib })
    return
  end if
  if x.mkind = "album" then
    go("AlbumScreen", { id: x.lib })
    return
  end if
  ' Anything in the library opens its page: the page reads the library itself, so a file on disk always plays
  ' (Radarr's search can say "no file" for a movie that has one). With nothing on disk, the page says so
  ' and admins get Find releases there.
  if x.have or x.lib <> "" then
    go("DetailsScreen", { kind: x.mkind, id: x.lib })
    return
  end if
  ' Not in the library: the same kind of page, with Add to Watchlist and the trailer
  go("TitleScreen", { kind: x.mkind, ext: x.ext })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "right" and m.keyboard.IsInFocusChain() and m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 then
    m.inGrid = true
    m.grid.SetFocus(true)
    return true
  end if
  if key = "left" and m.grid.HasFocus() then
    m.inGrid = false
    m.keyboard.SetFocus(true)
    return true
  end if
  return false
end function
