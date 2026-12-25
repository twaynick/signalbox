sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("count").font = fnt("mono", 26)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("rowItemSelected", "onSelect")
  m.grid.ObserveField("rowItemFocused", "onScroll")
  m.perRow = 7
  ' All (when both are connected), Movies, Shows
  m.tabDefs = [{ id: "all", name: "All", icon: "library" }, { id: "movies", name: "Movies", icon: "movies" }, { id: "shows", name: "Shows", icon: "shows" }, { id: "categories", name: "Categories", icon: "tag" }, { id: "collections", name: "Collections", icon: "stack" }, { id: "playlists", name: "Playlists", icon: "playlist" }]
  m.tabNodes = []
  m.cat = ""
  m.tabIndex = 0
  m.tab = "all"
  m.zone = "tabs"
  m.loading = false
  m.toGrid = false
  m.visit = 0 ' counts tab changes, so a late answer for an earlier one is left out
  buildTabs()
  placeCount()
  watchLoading(m.top.FindNode("status"))
  m.global.ObserveField("menuOpen", "paintTabs") ' no tab is lit while they're in the menu
end sub

' One category is this same page with only what's in it: { cat, name, movies, shows }
sub onArgs()
  a = m.top.args
  if a = invalid or a.cat = invalid then return
  m.cat = a.cat
  m.top.FindNode("title").text = a.name
  m.toGrid = true ' straight to the posters
  if a.movies > 0 and a.shows > 0 then
    m.tabDefs = [m.tabDefs[0], m.tabDefs[1], m.tabDefs[2]]
  else
    m.tabDefs = [] ' nothing to choose between
    m.grid.translation = [172, 190]
    m.top.FindNode("status").translation = [180, 220]
  end if
  buildTabs()
  placeCount()
end sub

' How many there are, next to the page's name (the tabs need the whole line under it)
sub placeCount()
  w = m.top.FindNode("title").localBoundingRect().width
  m.top.FindNode("count").translation = [180 + Int(w) + 32, 94]
end sub

sub buildTabs()
  box_ = m.top.FindNode("tabs")
  box_.RemoveChildrenIndex(box_.GetChildCount(), 0)
  m.tabNodes = []
  x = 0
  for each t in m.tabDefs
    n = box_.CreateChild("SbButton")
    n.icon = t.icon ' SignalBox's own icons (roku/images/nav_*.png)
    n.text = t.name
    n.translation = [x, 0]
    x = x + n.width + 16
    m.tabNodes.Push(n)
  end for
end sub

' Lists that come all at once, not a page at a time
function isLists() as boolean
  return m.tab = "categories" or m.tab = "collections" or m.tab = "playlists"
end function

sub onTakeFocus()
  if m.grid.content = invalid then load(true)
  focusZone(m.zone)
end sub
sub onResumed()
  ' Back from a playlist that was changed or deleted (the old tiles stay until the new ones are here)
  if m.tab = "playlists" then apiCall(pageId(), "GET", "/api/tv/playlists")
end sub
sub listMade(_r as object)
  onResumed()
end sub
sub onLeaving()
end sub

sub focusZone(z as string)
  if z = "grid" and m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 and m.grid.content.GetChild(0).GetChildCount() > 0 then
    m.zone = "grid"
    m.grid.SetFocus(true)
  else
    m.zone = "tabs"
    ' Focus a sibling of the grid (not this screen, its parent): a parent asking for the focus
    ' back from a child it already contains doesn't always get it, and the grid kept the arrows
    m.top.FindNode("tabs").SetFocus(true)
  end if
  paintTabs()
end sub

' The chosen tab stays lit; the one with the focus is filled in
sub paintTabs()
  for i = 0 to m.tabNodes.Count() - 1
    n = m.tabNodes[i]
    n.focused = (m.global.menuOpen <> true and m.zone = "tabs" and i = m.tabIndex)
    n.primary = (i = m.tabIndex)
  end for
end sub

sub pickTab(i as integer)
  if i < 0 or i >= m.tabDefs.Count() then return
  m.tabIndex = i
  paintTabs()
  if m.tabDefs[i].id <> m.tab then
    m.tab = m.tabDefs[i].id
    load(true)
  end if
end sub

function pageId() as string
  return "page-" + m.visit.ToStr()
end function

sub load(reset as boolean)
  if reset then
    m.visit = m.visit + 1
    m.loading = false
    m.offset = 0
    m.total = -1
    m.grid.content = CreateObject("roSGNode", "ContentNode")
    m.top.FindNode("status").text = "Loading…"
    m.top.FindNode("count").text = ""
  end if
  if m.loading then return
  if isLists() then
    apiCall(pageId(), "GET", "/api/tv/" + m.tab)
    return
  end if
  m.loading = true
  only = ""
  if m.cat <> "" then only = "&cat=" + m.cat.EncodeUriComponent()
  apiCall(pageId(), "GET", "/api/tv/library/" + m.tab + "?sort=added&limit=70&offset=" + m.offset.ToStr() + only)
end sub

sub handleApi(id as string, r as object)
  if listsApi(id, r) then return
  if id <> pageId() then return
  m.loading = false
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    if m.tab = "categories" and r.status = 404 then status.text = "Categories need SignalBox 0.103 or newer on your server."
    return
  end if
  if isLists() then
    showLists(r.data.items)
    return
  end if
  root = m.grid.content
  for each x in r.data.items
    sub_ = ""
    if x.year <> invalid then sub_ = x.year.ToStr()
    if x.episodes <> invalid then sub_ = x.episodes.ToStr() + " episodes"
    pct = 0
    if x.progress <> invalid and x.progress.done <> true then pct = x.progress.pct
    kind = "movie"
    if m.tab = "shows" or x.kind = "show" then kind = "show"
    ' Fill the last row up to 7, then start a new one
    last = invalid
    if root.GetChildCount() > 0 then last = root.GetChild(root.GetChildCount() - 1)
    if last = invalid or last.GetChildCount() >= m.perRow then last = root.CreateChild("ContentNode")
    item(last, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, sid: x.id.ToStr(), pct: pct, mkind: kind })
  end for
  m.offset = m.offset + r.data.items.Count()
  m.total = r.data.total
  count = m.top.FindNode("count")
  if m.tab = "all" and m.cat <> "" then
    count.text = UCase(inCategory(r.data))
  else if m.tab = "all" then
    count.text = UCase(countText(r.data.movies, "movie", "movies") + "  ·  " + countText(r.data.shows, "show", "shows"))
  else if m.tab = "shows" then
    count.text = UCase(countText(m.total, "show", "shows"))
  else
    count.text = UCase(countText(m.total, "movie", "movies"))
  end if
  if m.offset = 0 then
    status.text = "Nothing here yet."
  else
    status.text = ""
  end if
  if m.toGrid and m.offset > 0 then
    m.toGrid = false
    if mayFocus() then focusZone("grid") else m.zone = "grid"
  end if
end sub

' Categories, collections and playlists come all at once
sub showLists(items as object)
  own = m.tab = "playlists"
  at = m.grid.rowItemFocused
  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  if own then item(line, { title: "New playlist", HDPosterUrl: "pkg:/images/poster_new.png", ShortDescriptionLine1: "", sid: "", pct: 0, mkind: "newlist" })
  for each x in items
    if line.GetChildCount() >= m.perRow then line = root.CreateChild("ContentNode")
    four = []
    if x.posters <> invalid and x.posters.Count() = 4 then
      for each p in x.posters
        four.Push(mediaUrl(p))
      end for
    end if
    if own then
      item(line, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: titlesText(x.count), sid: x.id.ToStr(), pct: 0, mkind: "playlist", four: four })
    else if m.tab = "categories" then
      item(line, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: inCategory(x), sid: x.id, pct: 0, mkind: "category", four: four, movies: x.movies, shows: x.shows })
    else
      badge = ""
      if x.watched = x.count then badge = "Watched"
      item(line, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: x.count.ToStr() + " movies", sid: x.id.ToStr(), pct: Int(x.watched * 100 / x.count), mkind: "collection", badge: badge, badgeColor: theme().green })
    end if
  end for
  n = items.Count()
  m.total = n
  m.offset = n
  m.grid.content = root
  if at <> invalid and at.Count() = 2 and at[0] >= 0 and at[0] < root.GetChildCount() then
    if at[1] >= root.GetChild(at[0]).GetChildCount() then at = [at[0], root.GetChild(at[0]).GetChildCount() - 1]
    if at[1] >= 0 then m.grid.jumpToRowItem = at
  end if
  word = "COLLECTION"
  if own then word = "PLAYLIST"
  if n <> 1 then word = word + "S"
  if m.tab = "categories" then
    word = "CATEGORIES"
    if n = 1 then word = "CATEGORY"
  end if
  m.top.FindNode("count").text = n.ToStr() + " " + word
  status = m.top.FindNode("status")
  status.text = ""
  if n = 0 and m.tab = "categories" then
    status.text = "They show up once you have movies or shows."
  else if n = 0 and not own then
    status.text = "When you have two or more movies from the same series, they show up here together."
  end if
  if m.zone = "grid" and mayFocus() and m.plDialog = invalid then focusZone("grid")
end sub

' Load the next page when they get near the end
sub onScroll()
  f = m.grid.rowItemFocused
  if f = invalid or f.Count() < 2 then return
  at = f[0] * m.perRow + f[1]
  if m.total > 0 and m.offset < m.total and at > m.offset - 15 then load(false)
end sub

sub onSelect()
  f = m.grid.rowItemSelected
  x = m.grid.content.GetChild(f[0]).GetChild(f[1])
  if x.mkind = "newlist" then
    newPlaylist()
  else if x.mkind = "category" then
    go("LibraryScreen", { cat: x.sid, name: x.title, movies: x.movies, shows: x.shows })
  else if x.mkind = "collection" or x.mkind = "playlist" then
    go("ListScreen", { kind: x.mkind, id: x.sid })
  else
    go("DetailsScreen", { kind: x.mkind, id: x.sid })
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "tabs" then
    if key = "left" then
      if m.tabIndex = 0 or m.tabNodes.Count() = 0 then return false ' the menu
      pickTab(m.tabIndex - 1)
      return true
    else if key = "right" and m.tabIndex < m.tabNodes.Count() - 1 then
      pickTab(m.tabIndex + 1)
      return true
    else if key = "down" or key = "OK" then
      focusZone("grid")
      return true
    end if
    return false ' up and right: the now-playing card, when it's there
  end if
  ' Up from the top row of posters goes back to the tabs
  if key = "up" and m.tabNodes.Count() > 0 then
    focusZone("tabs")
    return true
  end if
  return false
end function
