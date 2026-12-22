sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("count").font = fnt("mono", 26)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("hint").font = fnt("mono", 22)
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("rowItemSelected", "onSelect")
  m.grid.ObserveField("rowItemFocused", "onScroll")
  m.perRow = 7
  m.tabNodes = []
  m.tabIndex = 0
  m.zone = "tabs"
  m.loading = false
  m.pics = []
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.started <> true then
    m.started = true
    if m.top.args.album <> invalid then
      ' One album (a folder): its folders, then its photos
      m.top.FindNode("title").text = m.top.args.name
      m.grid.translation = [132, 190]
      m.top.FindNode("count").translation = [1000, 86]
      m.zone = "grid"
      load("album")
    else
      x = 0
      for each t in ["Timeline", "Albums"]
        n = m.top.FindNode("tabs").CreateChild("SbButton")
        n.text = t
        n.translation = [x, 0]
        x = x + n.width + 16
        m.tabNodes.Push(n)
      end for
      load("timeline")
    end if
  end if
  focusZone(m.zone)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

function hasItems() as boolean
  return m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 and m.grid.content.GetChild(0).GetChildCount() > 0
end function

sub focusZone(z as string)
  if z = "grid" and hasItems() then
    m.zone = "grid"
    m.grid.SetFocus(true)
  else if m.tabNodes.Count() > 0 then
    m.zone = "tabs"
    m.top.FindNode("tabs").SetFocus(true)
  else
    m.zone = "grid"
    m.top.SetFocus(true)
  end if
  for i = 0 to m.tabNodes.Count() - 1
    m.tabNodes[i].focused = (m.zone = "tabs" and i = m.tabIndex)
    m.tabNodes[i].primary = (i = m.tabIndex)
  end for
end sub

sub load(mode as string)
  m.mode = mode
  m.offset = 0
  m.total = -1
  m.pics = []
  m.grid.content = CreateObject("roSGNode", "ContentNode")
  if mode = "timeline" then
    m.grid.itemSize = [1760, 236]
    m.grid.rowItemSize = [[236, 236]]
    m.top.FindNode("hint").text = "Press Play for a slideshow"
  else
    m.grid.itemSize = [1760, 316]
    m.grid.rowItemSize = [[236, 316]]
    m.top.FindNode("hint").text = ""
  end if
  m.top.FindNode("status").text = "Loading…"
  m.top.FindNode("count").text = ""
  m.loading = false
  more()
end sub

sub more()
  if m.loading then return
  m.loading = true
  if m.mode = "timeline" then
    apiCall("timeline", "GET", "/api/tv/photos/timeline?limit=140&offset=" + m.offset.ToStr())
  else if m.mode = "albums" then
    apiCall("home", "GET", "/api/tv/photos/home")
  else
    apiCall("album", "GET", "/api/tv/photos/album/" + m.top.args.album + "?path=" + m.top.args.path.EncodeUriComponent())
  end if
end sub

' Adds a tile, filling the last row up to 7 before starting a new one
sub add(fields as object)
  root = m.grid.content
  last = invalid
  if root.GetChildCount() > 0 then last = root.GetChild(root.GetChildCount() - 1)
  if last = invalid or last.GetChildCount() >= m.perRow then last = root.CreateChild("ContentNode")
  item(last, fields)
end sub

sub addPhoto(x as object, label as boolean)
  badge = ""
  if x.v = true then
    badge = "VIDEO"
    if x.dur <> invalid and x.dur > 0 then badge = clockText(x.dur)
  end if
  sub_ = ""
  if label then sub_ = dayText(x.t)
  add({ title: "", HDPosterUrl: mediaUrl(x.thumb), ShortDescriptionLine1: sub_, badge: badge, pic: m.pics.Count() })
  m.pics.Push({ full: mediaUrl(x.full), file: mediaUrl(x.file), v: x.v = true, name: x.name, t: x.t })
end sub

sub addAlbum(a as object, id as string, path as string)
  n = a.count
  word = " items"
  if n = 1 then word = " item"
  add({ title: a.name, HDPosterUrl: mediaUrl(a.coverUrl), ShortDescriptionLine1: n.ToStr() + word, album: id, path: path, pic: -1 })
end sub

sub handleApi(id as string, r as object)
  m.loading = false
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  d = r.data
  if id = "timeline" and m.mode = "timeline" then
    for each x in d.items
      addPhoto(x, false)
    end for
    m.offset = m.offset + d.items.Count()
    m.total = d.total
    m.top.FindNode("count").text = m.total.ToStr() + " ITEMS"
    onScroll()
  else if id = "home" and m.mode = "albums" then
    if d.albums.Count() = 1 then
      ' One photo folder: its own folders are the albums
      m.single = d.albums[0]
      m.mode = "albums"
      apiCall("single", "GET", "/api/tv/photos/album/" + d.albums[0].id)
      return
    end if
    for each a in d.albums
      addAlbum(a, a.id, "")
    end for
    m.top.FindNode("count").text = d.albums.Count().ToStr() + " ALBUMS"
  else if id = "single" and m.mode = "albums" then
    for each a in d.dirs
      addAlbum(a, d.id, a.path)
    end for
    if d.items.Count() > 0 then addAlbum({ name: "Other photos", count: d.items.Count(), coverUrl: d.items[0].thumb }, d.id, "")
    m.top.FindNode("count").text = d.dirs.Count().ToStr() + " ALBUMS"
  else if id = "album" and m.mode = "album" then
    for each a in d.dirs
      addAlbum(a, d.id, a.path)
    end for
    for each x in d.items
      addPhoto(x, true)
    end for
    m.top.FindNode("count").text = d.count.ToStr() + " ITEMS"
    if d.items.Count() > 0 then m.top.FindNode("hint").text = "Press Play for a slideshow"
  else
    return
  end if
  if hasItems() then status.text = "" else status.text = "Nothing here yet."
  if m.zone = "grid" then focusZone("grid")
end sub

' "Jul 4, 2023" (the TV's own time zone)
function dayText(t as dynamic) as string
  if t = invalid then return ""
  dt = CreateObject("roDateTime")
  dt.FromSeconds(Int(t / 1000))
  dt.ToLocalTime()
  names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return names[dt.GetMonth() - 1] + " " + dt.GetDayOfMonth().ToStr() + ", " + dt.GetYear().ToStr()
end function

function monthText(t as dynamic) as string
  if t = invalid then return ""
  dt = CreateObject("roDateTime")
  dt.FromSeconds(Int(t / 1000))
  dt.ToLocalTime()
  names = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"]
  return names[dt.GetMonth() - 1] + " " + dt.GetYear().ToStr()
end function

function focusedNode() as object
  f = m.grid.rowItemFocused
  if f = invalid or f.Count() < 2 or not hasItems() then return invalid
  r = m.grid.content.GetChild(f[0])
  if r = invalid then return invalid
  return r.GetChild(f[1])
end function

' The timeline: show the month of the photo in focus, and load more near the end
sub onScroll()
  if m.mode <> "timeline" then return
  x = focusedNode()
  if x <> invalid and x.pic >= 0 and x.pic < m.pics.Count() then
    m.top.FindNode("count").text = monthText(m.pics[x.pic].t) + "  ·  " + m.total.ToStr() + " ITEMS"
  end if
  f = m.grid.rowItemFocused
  at = 0
  if f <> invalid and f.Count() >= 2 then at = f[0] * m.perRow + f[1]
  if m.total > 0 and m.offset < m.total and at > m.offset - 30 then more()
end sub

sub openPic(x as object, slideshow as boolean)
  ' The viewer gets the photos (not the albums) of this list
  go("PhotoViewerScreen", { items: m.pics, index: x.pic, slideshow: slideshow })
end sub

sub onSelect()
  f = m.grid.rowItemSelected
  x = m.grid.content.GetChild(f[0]).GetChild(f[1])
  if x.pic >= 0 then
    openPic(x, false)
  else
    go("PhotosScreen", { album: x.album, path: x.path, name: x.title })
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "tabs" then
    if key = "left" and m.tabIndex > 0 then
      m.tabIndex = 0
      load("timeline")
      focusZone("tabs")
      return true
    else if key = "right" and m.tabIndex < 1 then
      m.tabIndex = 1
      load("albums")
      focusZone("tabs")
      return true
    else if key = "down" or key = "OK" then
      focusZone("grid")
      return true
    end if
    return key = "up" or key = "left" or key = "right"
  end if
  if key = "play" then
    x = focusedNode()
    if x <> invalid and x.pic >= 0 then
      openPic(x, true)
      return true
    end if
    if m.pics.Count() > 0 then
      go("PhotoViewerScreen", { items: m.pics, index: 0, slideshow: true })
      return true
    end if
  end if
  if key = "up" and m.tabNodes.Count() > 0 then
    focusZone("tabs")
    return true
  end if
  return false
end function
