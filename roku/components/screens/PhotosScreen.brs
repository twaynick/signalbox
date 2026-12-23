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
  m.gen = 0
  m.zone = "tabs"
  m.loading = false
  m.pics = []
  m.ahead = []
  m.lastRow = 0
  m.global.ObserveField("menuOpen", "paintTabs") ' no tab is lit while they're in the menu
end sub

sub onTakeFocus()
  if m.started <> true then
    m.started = true
    if m.top.args.album <> invalid or m.top.args.feed <> invalid then
      ' One album: a folder (its folders, then its photos), or a long list that loads as you go (args.feed)
      m.top.FindNode("title").text = m.top.args.name
      m.grid.translation = [132, 190]
      m.top.FindNode("count").translation = [1000, 86]
      m.zone = "grid"
      watchLoading(m.top.FindNode("status"))
      if m.top.args.feed <> invalid then load("feed") else load("album")
    else
      ' Opened from the menu: everything moves over to leave room for it
      for each id in ["title", "tabs", "count", "grid", "status", "hint"]
        n = m.top.FindNode(id)
        n.translation = [n.translation[0] + 40, n.translation[1]]
      end for
      watchLoading(m.top.FindNode("status")) ' it remembers where the words go, so only once they're in place
      x = 0
      ' With Immich on this TV, its library comes first and the photo folders get a tab of their own
      if m.global.immich = "on" then
        m.tabs = [["imtimeline", "Timeline"], ["imfavorites", "Favorites"], ["imalbums", "Albums"], ["impeople", "People"]]
        if m.global.canPhotos = true then m.tabs.Push(["folders", "Folders"])
      else
        m.tabs = [["timeline", "Timeline"], ["albums", "Albums"]]
      end if
      for each t in m.tabs
        n = m.top.FindNode("tabs").CreateChild("SbButton")
        n.text = t[1]
        n.translation = [x, 0]
        x = x + n.width + 16
        m.tabNodes.Push(n)
      end for
      ' The count stays clear of the last tab
      if x > 840 then m.top.FindNode("count").translation = [1040, 86]
      load(m.tabs[0][0])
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
  paintTabs()
end sub

sub paintTabs()
  for i = 0 to m.tabNodes.Count() - 1
    m.tabNodes[i].focused = (m.global.menuOpen <> true and m.zone = "tabs" and i = m.tabIndex)
    m.tabNodes[i].primary = (i = m.tabIndex)
  end for
end sub

sub load(mode as string)
  m.mode = mode
  m.feed = ""
  if mode = "timeline" then
    m.feed = "/api/tv/photos/timeline?"
  else if mode = "imtimeline" or mode = "imfavorites" then
    m.feed = "/api/tv/immich/page?view=" + Mid(mode, 3) + "&"
  else if mode = "feed" then
    m.feed = m.top.args.feed
  end if
  ' Answers for a tab that was left are ignored
  m.gen = m.gen + 1
  m.offset = 0
  m.lastRow = 0
  m.total = -1
  m.pics = []
  m.grid.content = CreateObject("roSGNode", "ContentNode")
  if m.feed <> "" then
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
  ' The menu may have asked for the first ones already
  first = m.top.args.first
  if first <> invalid and m.used <> true and first.feed = m.feed then
    m.used = true
    m.loading = true
    handleApi("feed:" + m.gen.ToStr(), { ok: true, data: first.data })
    return
  end if
  more()
end sub

sub more()
  if m.loading then return
  m.loading = true
  gen = ":" + m.gen.ToStr()
  if m.feed <> "" then
    ' Two screens of them first, so there's something to see sooner
    limit = "140"
    if m.offset = 0 then limit = "42"
    apiCall("feed" + gen, "GET", m.feed + "limit=" + limit + "&offset=" + m.offset.ToStr())
  else if m.mode = "albums" or m.mode = "folders" then
    apiCall("home" + gen, "GET", "/api/tv/photos/home")
  else if m.mode = "imalbums" then
    apiCall("imalbums" + gen, "GET", "/api/tv/immich/albums")
  else if m.mode = "impeople" then
    apiCall("impeople" + gen, "GET", "/api/tv/immich/people")
  else
    apiCall("album" + gen, "GET", "/api/tv/photos/album/" + m.top.args.album + "?path=" + m.top.args.path.EncodeUriComponent())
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
  if label then sub_ = dayText(x)
  add({ title: "", HDPosterUrl: mediaUrl(x.thumb), ShortDescriptionLine1: sub_, badge: badge, pic: m.pics.Count() })
  m.pics.Push(photoOf(x))
end sub

' An album or person that opens as one long list
sub addFeed(name as string, line as string, cover as dynamic, feed as string)
  add({ title: name, HDPosterUrl: mediaUrl(cover), ShortDescriptionLine1: line, feed: feed, pic: -1 })
end sub

' On the Folders tab, all of them together come first
sub addEverything()
  if m.mode = "folders" then addFeed("Everything", "All folders", "", "/api/tv/photos/timeline?")
end sub

function countText(n as integer, one as string, many as string) as string
  if n = 1 then return "1 " + one
  return n.ToStr() + " " + many
end function

sub addAlbum(a as object, id as string, path as string)
  add({ title: a.name, HDPosterUrl: mediaUrl(a.coverUrl), ShortDescriptionLine1: countText(a.count, "item", "items"), album: id, path: path, pic: -1 })
end sub

sub handleApi(tag as string, r as object)
  parts = tag.Split(":")
  if parts.Count() < 2 or parts[1] <> m.gen.ToStr() then return
  id = parts[0]
  m.loading = false
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  d = r.data
  if id = "feed" then
    for each x in d.items
      addPhoto(x, false)
    end for
    was = m.offset
    if d.next <> invalid then m.offset = d.next else m.offset = m.offset + d.items.Count()
    m.total = d.total
    if m.offset <= was then m.total = m.offset
    m.top.FindNode("count").text = UCase(countText(d.total, "item", "items"))
    onScroll()
  else if id = "home" then
    if d.albums.Count() = 1 then
      ' One photo folder: its own folders are the albums
      m.single = d.albums[0]
      apiCall("single:" + m.gen.ToStr(), "GET", "/api/tv/photos/album/" + d.albums[0].id)
      return
    end if
    addEverything()
    for each a in d.albums
      addAlbum(a, a.id, "")
    end for
    m.top.FindNode("count").text = UCase(countText(d.albums.Count(), "album", "albums"))
  else if id = "single" then
    addEverything()
    for each a in d.dirs
      addAlbum(a, d.id, a.path)
    end for
    if d.items.Count() > 0 then addAlbum({ name: "Other photos", count: d.items.Count(), coverUrl: d.items[0].thumb }, d.id, "")
    m.top.FindNode("count").text = UCase(countText(d.dirs.Count(), "album", "albums"))
  else if id = "imalbums" then
    for each a in d.albums
      addFeed(a.name, countText(a.count, "item", "items"), a.coverUrl, "/api/tv/immich/page?view=album&id=" + a.id + "&order=" + a.order + "&")
    end for
    m.top.FindNode("count").text = UCase(countText(d.albums.Count(), "album", "albums"))
  else if id = "impeople" then
    for each p in d.people
      addFeed(p.name, "", p.coverUrl, "/api/tv/immich/page?view=person&id=" + p.id + "&")
    end for
    m.top.FindNode("count").text = UCase(countText(d.people.Count(), "person", "people"))
  else if id = "album" then
    for each a in d.dirs
      addAlbum(a, d.id, a.path)
    end for
    for each x in d.items
      addPhoto(x, true)
    end for
    m.top.FindNode("count").text = UCase(countText(d.count, "item", "items"))
    if d.items.Count() > 0 then m.top.FindNode("hint").text = "Press Play for a slideshow"
  else
    return
  end if
  if hasItems() then
    status.text = ""
  else if m.mode = "imfavorites" then
    status.text = "No favorites yet. The ones you mark in Immich or on the web show up here."
  else if m.mode = "impeople" then
    status.text = "Give people a name in Immich or on the web, and they show up here."
  else
    status.text = "Nothing here yet."
  end if
  if m.zone = "grid" and mayFocus() then focusZone("grid")
end sub

function focusedNode() as object
  f = m.grid.rowItemFocused
  if f = invalid or f.Count() < 2 or not hasItems() then return invalid
  r = m.grid.content.GetChild(f[0])
  if r = invalid then return invalid
  return r.GetChild(f[1])
end function

' The timeline: show the month of the photo in focus, and load more near the end
sub onScroll()
  if m.feed = "" then return
  x = focusedNode()
  if x <> invalid and x.pic >= 0 and x.pic < m.pics.Count() then
    m.top.FindNode("count").text = monthText(m.pics[x.pic]) + "  ·  " + UCase(countText(m.total, "item", "items"))
  end if
  f = m.grid.rowItemFocused
  at = 0
  if f <> invalid and f.Count() >= 2 then at = f[0] * m.perRow + f[1]
  if m.total > 0 and m.offset < m.total and at > m.offset - 30 then more()
  if f <> invalid and f.Count() >= 2 then loadAhead(f[0])
end sub

' Going down: the pictures of the next rows start loading before they're on screen
sub loadAhead(row as integer)
  down = row > m.lastRow
  if row = m.lastRow then return
  m.lastRow = row
  if not down then return
  if m.ahead.Count() = 0 then
    box_ = m.top.CreateChild("Group")
    box_.opacity = 0
    for i = 0 to m.perRow * 2 - 1
      p = box_.CreateChild("Poster")
      aheadPoster(p)
      m.ahead.Push(p)
    end for
  end if
  for r = 3 to 2 step -1 ' the nearer row last: a Roku starts with what it was asked for last
    line = m.grid.content.GetChild(row + r)
    if line <> invalid then
      for i = 0 to line.GetChildCount() - 1
        ' Each row has its own seven, by turns, so one that's still loading is left alone
        m.ahead[((row + r) Mod 2) * m.perRow + i].uri = line.GetChild(i).HDPosterUrl
      end for
    end if
  end for
end sub

sub openPic(x as object, slideshow as boolean)
  ' The viewer gets the photos (not the albums) of this list
  openAt(x.pic, slideshow)
end sub

' A long list goes along with where it goes on, so the viewer can carry on past what's loaded here
sub openAt(i as integer, slideshow as boolean)
  a = { items: m.pics, index: i, slideshow: slideshow }
  if m.feed <> "" then
    a.feed = m.feed
    a.offset = m.offset
    a.total = m.total
  end if
  go("PhotoViewerScreen", a)
end sub

sub onSelect()
  f = m.grid.rowItemSelected
  x = m.grid.content.GetChild(f[0]).GetChild(f[1])
  if x.pic >= 0 then
    openPic(x, false)
  else if orEmpty(x.feed) <> "" then
    go("PhotosScreen", { feed: x.feed, name: x.title })
  else
    go("PhotosScreen", { album: x.album, path: x.path, name: x.title })
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "tabs" then
    if key = "left" and m.tabIndex > 0 then
      m.tabIndex = m.tabIndex - 1
      load(m.tabs[m.tabIndex][0])
      focusZone("tabs")
      return true
    else if key = "right" and m.tabIndex < m.tabNodes.Count() - 1 then
      m.tabIndex = m.tabIndex + 1
      load(m.tabs[m.tabIndex][0])
      focusZone("tabs")
      return true
    else if key = "down" or key = "OK" then
      focusZone("grid")
      return true
    end if
    return key = "up" or key = "right" ' left from the first tab opens the menu
  end if
  if key = "play" then
    x = focusedNode()
    if x <> invalid and x.pic >= 0 then
      openPic(x, true)
      return true
    end if
    if m.pics.Count() > 0 then
      openAt(0, true)
      return true
    end if
  end if
  if key = "up" and m.tabNodes.Count() > 0 then
    focusZone("tabs")
    return true
  end if
  return false
end function
